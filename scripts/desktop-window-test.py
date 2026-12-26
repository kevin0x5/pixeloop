#!/usr/bin/env python3
"""Run the installed desktop plugin on temporary data. Requires Playwright for Python and Node."""
import argparse
import filecmp
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from playwright.sync_api import Error, TimeoutError as PlaywrightTimeout, expect, sync_playwright


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def connect(pw, app, port):
    deadline = time.monotonic() + 35
    browser = None
    while time.monotonic() < deadline:
        if app.poll() is not None:
            raise RuntimeError("测试窗口未能启动。请确认本机允许启动独立的 DSH 配置。")
        if browser is None or not browser.is_connected():
            try:
                browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=1800)
            except Error:
                time.sleep(.3)
                continue
        for context in browser.contexts:
            for page in context.pages:
                if page.url.startswith("dsh-app://app/"):
                    return page
        # CDP can be ready before the first window. Yield to Playwright so
        # it receives creation and navigation events even on a cold start.
        if not browser.contexts:
            raise RuntimeError("未找到 DSH 测试窗口的浏览器上下文。")
        try:
            browser.contexts[0].wait_for_event("page", timeout=250)
        except PlaywrightTimeout:
            pass
    raise RuntimeError("未连接到测试用的 DSH 窗口。")


def check_export(page, title, directory, *, preview=False):
    """Check the actual files from an isolated desktop download, including reopening."""
    directory.mkdir()
    cdp = page.context.new_cdp_session(page)
    cdp.send("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": str(directory)})
    posts = []

    def track(request):
        url = urlsplit(request.url)
        route = parse_qs(url.query).get("route", [url.path])[0]
        if request.method == "POST" and route.endswith(("/render", "/continue-review")):
            if route.endswith("/render") and request.post_data_json.get("allowPreview") is not True:
                posts.append("strict")
            posts.append(route.rsplit("/", 1)[-1])

    def received():
        deadline = time.monotonic() + 120
        while time.monotonic() < deadline:
            for path in directory.glob("*.mp4"):
                if path.stat().st_size > 32:
                    with path.open("rb") as stream:
                        if stream.read(8)[4:] == b"ftyp":
                            return path
            page.wait_for_timeout(250)
        raise AssertionError("没有收到导出的视频文件")

    page.on("request", track)
    try:
        page.get_by_role("button", name="导出视频", exact=True).click()
        expect(page.get_by_role("progressbar", name="视频导出进度")).to_be_visible()
        download = received()
        first = download.rename(directory / "original.bin")
        # A captioned import has no production review yet. Keep its local
        # MP4 visibly distinct from reviewed films, including after reopen.
        if ("预览版" in download.name) != preview:
            raise AssertionError("下载的文件名与实际审片状态不符")
        save = page.get_by_role("button", name="下载预览版" if preview else "下载视频", exact=True)
        expect(save).to_be_visible()
        expect(page.get_by_role("button", name="导出视频", exact=True)).to_have_count(0)
        expect(page.locator(".px-studio-header")).to_contain_text("视频预览" if preview else "MP4")
        page.get_by_role("button", name="返回作品列表").click()
        page.locator(".px-media-card").filter(has_text=title).locator(".px-media-open").click()
        save.click()
        second = received()
        if not filecmp.cmp(first, second, shallow=False) or posts != ["render"]:
            raise AssertionError("再次下载应直接取得同一份 MP4，无需重新导出或使用模型")
        print("本机导出与二次下载文件一致，仅渲染一次")
    finally:
        page.remove_listener("request", track)
        cdp.detach()



def check(page, title, downloads):
    page.set_default_timeout(12000)
    page.set_viewport_size({"width": 1300, "height": 870})

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    button("新创作").wait_for(timeout=30000)
    # The sidebar can appear before the first workspace is ready.
    page.locator('[data-composer-seat] [contenteditable="true"]:visible').first.wait_for(timeout=45000)
    button("新创作").click()
    starters = page.get_by_role("group", name="Pixeloop 创作类型")
    expect(starters).to_be_visible(timeout=20000)
    editor = page.locator('[data-composer-seat] [contenteditable="true"]:visible')
    expect(editor).to_have_count(1)
    expect(editor).to_be_empty()
    for kind, ending in [("视频", "一支视频，"), ("图片", "一张海报，"), ("3D 动画", "一段 3D 动画，"), ("音乐", "一段器乐，")]:
        starters.get_by_role("button", name=kind, exact=True).click()
        expect(editor).to_be_focused()
        expect(editor).to_contain_text(ending)
        if editor.inner_text().count("Pixeloop") != 1:
            raise AssertionError("切换创作类型时重复添加了开头")
    expect(button("视频设置")).to_be_hidden()
    prefix = editor.inner_text()
    y = editor.bounding_box()["y"]
    page.keyboard.insert_text("雨天的电钢琴")
    expect(editor).to_have_text(prefix + "雨天的电钢琴")
    expect(starters).to_be_hidden()
    if abs(editor.bounding_box()["y"] - y) > 1:
        raise AssertionError("输入过程中编辑器位置跳动")
    page.keyboard.press("Meta+a")
    page.keyboard.press("Backspace")
    expect(starters).to_be_visible(timeout=20000)
    starters.get_by_role("button", name="视频", exact=True).click()
    # Clicking the native file picker should not leave a keyboard ring.
    upload = page.get_by_label("添加创作资料", exact=True)
    ring = lambda: upload.evaluate("el=>getComputedStyle(el.closest('.px-file')).outlineStyle")
    with page.expect_file_chooser() as picker:
        upload.click()
    picker.value.set_files([])
    page.mouse.move(5, 5)
    if ring() != "none":
        raise AssertionError("取消文件选择后出现了多余的焦点框")
    page.keyboard.press("Tab")
    page.keyboard.press("Shift+Tab")
    expect(upload).to_be_focused()
    if ring() == "none":
        raise AssertionError("键盘聚焦时没有定位提示")
    print("素材入口鼠标取消和键盘焦点通过")
    button("视频设置").click()
    panel = page.get_by_role("dialog", name="视频设置")
    expect(panel.locator("select")).to_have_count(3)
    panel.get_by_label("画幅", exact=True).select_option("9:16")
    panel.get_by_label("时长", exact=True).select_option(label="15 秒")
    panel.get_by_label("配乐", exact=True).select_option("none")
    expect(panel).to_have_attribute("aria-busy", "false")
    page.keyboard.press("Escape")
    expect(panel).to_be_hidden()
    button("视频设置").click()
    expect(panel.get_by_label("画幅", exact=True)).to_have_value("9:16")
    expect(panel.get_by_label("配乐", exact=True)).to_have_value("none")
    button("恢复默认").click()
    expect(panel.get_by_label("画幅", exact=True)).to_have_value("")
    button("关闭视频设置").click()
    y_before_example = editor.bounding_box()["y"]
    starters.get_by_role("button", name="试试示例", exact=True).click()
    expect(editor).to_be_focused()
    expect(editor).to_contain_text("闪电只亮了一下")
    expect(starters).to_be_hidden()
    if abs(editor.bounding_box()["y"] - y_before_example) > 1:
        raise AssertionError("填入示例时编辑器位置跳动")
    page.keyboard.press("Meta+a")
    page.keyboard.press("Backspace")
    expect(starters).to_be_visible(timeout=20000)
    print("四种创作类型共用同一份 DSH 草稿，一键示例可用，未发送消息")

    entry = page.get_by_text("Pixeloop", exact=True).first
    if not entry.is_visible():
        button("更多").first.click()
    entry.click()
    item = page.locator(".px-media-open").filter(has_text=title)
    item.wait_for()
    expect(page.locator(".px-media-card")).to_have_count(1)
    expect(page.locator("main.px-library textarea:visible, main.px-library [contenteditable=true]")).to_have_count(0)
    expect(page.locator("main.px-library button[type=submit]:visible")).to_have_count(0)
    # The host supplies the icon size. Compare text origins as well as SVG boxes.
    neighbor = page.get_by_text("自动化任务", exact=True).first
    if neighbor.is_visible():
        for node in [entry, neighbor]:
            size = node.evaluate("el=>el.closest('button').querySelector('svg').getBoundingClientRect().width")
            if size != 16 or abs(node.bounding_box()["x"] - neighbor.bounding_box()["x"]) > 1:
                raise AssertionError("侧栏图标尺寸或文字未对齐")
    item.click()
    expect(button("播放")).to_be_enabled()
    canvas = page.locator("iframe.px-live-frame")
    frame = canvas.content_frame
    scenes = frame.locator("article[data-pixeloop-scene]")
    shots = page.locator(".px-mt-clip")
    expect(scenes.nth(0)).to_be_visible()
    expect(shots).to_have_count(0)
    expect(page.locator(".px-dock-tabs,.px-studio-dock")).to_have_count(0)
    export = page.locator(".px-studio-header")
    comment = page.locator(".px-transport-bar").get_by_role("button", name="加评论", exact=True)
    expect(comment).to_be_visible()
    expect(export.get_by_role("button", name="在对话中修改")).to_have_count(0)
    expect(export.get_by_role("button", name="导出视频")).to_be_visible()
    expect(export).to_contain_text("视频预览")
    expect(button("标记")).to_have_count(0)
    button("时间线").click()
    expect(comment).to_be_visible()
    shots.nth(1).click()
    expect(scenes.nth(1)).to_be_visible()
    expect(scenes.nth(0)).to_be_hidden()
    print("已确认实际切镜")
    button("播放").click()
    expect(button("暂停")).to_be_visible()
    button("暂停").click()
    expect(button("播放")).to_be_visible()

    # Leave the host running but interrupt only the disposable preview.
    canvas.evaluate("el => {el.srcdoc = '<body>paused</body>'}")
    frame.get_by_text("paused").wait_for()
    shots.first.click()
    expect(page.locator(".px-buffering")).to_be_visible()
    expect(page.locator(".px-canvas-status")).to_contain_text("没有响应", timeout=9000)
    button("重试").first.click()
    expect(button("播放")).to_be_enabled()
    expect(scenes.nth(0)).to_be_visible()
    button("返回作品列表").click()
    expect(item).to_be_visible()
    print("断连提示、重试和返回作品库通过")
    with page.expect_file_chooser() as dialog:
        button("导入文件").click()
    dialog.value.set_files({"name": "山里的清晨.txt", "mimeType": "text/plain",
                            "buffer": "晨雾散开\n阳光落在山脊".encode("utf-8")})
    header = page.locator(".px-studio-header")
    expect(header).to_contain_text("山里的清晨")
    expect(header).to_contain_text("6 秒")
    expect(button("导出视频")).to_be_visible()
    expect(page.locator(".px-mt-clip,.px-studio-dock,.px-dock-tabs")).to_have_count(0)
    button("时间线").click()
    expect(shots).to_have_count(2)
    expect(shots.first).to_contain_text("晨雾散开")
    expect(button("保存当前画面")).to_be_visible()
    if downloads is not None:
        check_export(page, "山里的清晨", downloads)
    button("返回作品列表").click()
    expect(page.locator(".px-media-card")).to_have_count(2)
    expect(page.locator("main.px-library textarea")).to_have_count(0)
    print("选文件直接导入、镜头识别与时间线通过")

    with page.expect_file_chooser() as subtitle:
        button("导入文件").click()
    script = ("1\n00:00:00,000 --> 00:00:01,730\n同一条查询分两路。\n\n"
              "2\n00:00:02,230 --> 00:00:04,270\n一路找原词，一路找近义词。\n\n"
              "3\n00:00:04,270 --> 00:00:06,000\n相同结果合并。")
    subtitle.value.set_files({"name": "合并结果.srt", "mimeType": "application/x-subrip",
                              "buffer": script.encode("utf-8")})
    expect(header).to_contain_text("合并结果")
    expect(header).to_contain_text("6 秒")
    expect(button("播放")).to_be_enabled()
    expect(frame.locator("#caption")).to_contain_text("同一条查询分两路")
    expect(scenes.first.locator(".px-flow-node")).to_have_count(4)
    if downloads is not None:
        check_export(page, "合并结果", downloads / "subtitles", preview=True)
    button("返回作品列表").click()
    expect(page.locator(".px-media-card")).to_have_count(3)
    print("SRT 文件导入、分流画面和字幕预览通过")

    item.click()
    expect(button("播放")).to_be_enabled()
    button("时间线").click()
    shots.nth(1).click()
    expect(scenes.nth(1)).to_be_visible()
    # Record notes out of order. Check that they reach the composer once,
    # in playback order, without submitting anything to the model.
    field = page.get_by_role("textbox", name="这一帧的评论")
    comment.click()
    field.fill("第二镜转场慢一点")
    button("记下这条").click()
    shots.first.click()
    expect(scenes.first).to_be_visible()
    comment.click()
    field.fill("第一镜标题往上移")
    field.press("Enter")
    notes = page.locator(".px-note-row")
    expect(notes).to_have_count(2)
    expect(notes.first).to_contain_text("第一镜标题往上移")
    expect(notes.last).to_contain_text("第二镜转场慢一点")
    notes.last.locator(".px-note-link").click()
    expect(scenes.nth(1)).to_be_visible()
    button("带到对话 · 2 条").click()
    reference = page.get_by_role("group", name="修改作品")
    expect(reference).to_be_visible()
    expect(editor).to_contain_text(title)
    expect(editor).to_contain_text("第二镜转场慢一点")
    draft = editor.inner_text()
    if ("工程 " in draft or draft.count("第一镜标题往上移") != 1
            or draft.count("第二镜转场慢一点") != 1 or draft.count("秒（第 ") != 2
            or draft.index("第一镜标题往上移") > draft.index("第二镜转场慢一点")):
        raise AssertionError("批量评论应按画面顺序各带入一次，保留帧号并隐藏工程编号")
    editor.press("Meta+ArrowDown")
    page.keyboard.insert_text("保留原声")
    expect(editor).to_contain_text("保留原声")
    before = editor.inner_text()
    body = before[before.index("请一次修改以下"):]
    if title not in before[:before.index("请一次修改以下")]:
        raise AssertionError("草稿缺少作品引用")
    button("移除作品引用").click()
    # The shot titles in the notes can legitimately match the project title.
    # Removing the project prefix must leave the entire note body intact.
    expect(reference).to_have_count(0)
    expect(editor).to_have_text(body)
    print("两处定格评论按时间带入同一份草稿，移除引用后评论和补充要求仍在，未发送请求")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", action="store_true", help="验证本机导出和再次下载")
    args = parser.parse_args()
    exe = os.getenv("PIXELOOP_DSH_APP", "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness")
    with tempfile.TemporaryDirectory(prefix="pixeloop-desktop-") as directory:
        root = Path(directory)
        title = "切镜检查 " + uuid4().hex[:12]
        data = root / "data"
        subprocess.run(["node", "--input-type=module", "-e", """
          import {NativeComposition} from './runtime/native-composition.mjs';
          const lib=new NativeComposition({root:process.argv[1]});
          try{
            await lib.createCreative({kind:'film',title:process.argv[2],duration:8,withMusic:false,
              brief:'山间咖啡，清晨手冲，从研磨到第一滴咖啡，片尾慢一点。'});
          }finally{await lib.close();}
        """, str(data / "native-compositions"), title], cwd=Path(__file__).resolve().parents[1], check=True)
        port = free_port()
        studio_port = free_port()
        while studio_port == port:
            studio_port = free_port()
        # Keep even unsent drafts out of the user's real sessions.
        source = Path(os.getenv("DSH_HOME", Path.home() / ".dsh")) / "profiles/desktop"
        plugin = (source / "node_modules/dsh-pixeloop").resolve(strict=True)
        if plugin != Path(__file__).resolve().parents[1]:
            raise RuntimeError("请先将 DSH 桌面插件链接到当前工程，避免误测其他版本。")
        home = root / "dsh"
        profile = home / "profiles/desktop"
        (profile / "node_modules").mkdir(parents=True)
        (profile / "node_modules/dsh-pixeloop").symlink_to(plugin, target_is_directory=True)
        (profile / "package.json").write_text(json.dumps({
            "name": "dsh-profile-desktop", "private": True,
            "dsh": {"profile": {"bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-pixeloop"]}},
            "dependencies": {"dsh-pixeloop": "link:" + str(plugin)},
        }))
        (profile / "cordis.yml").write_text("[]\n")
        (profile / "cordis.patch.yml").write_text("[]\n")
        env = dict(os.environ, DSH_HOME=str(home), PIXELOOP_DATA=str(data),
                   PIXELOOP_PORT=str(studio_port), DSH_TELEMETRY_DISABLED="1")
        with (root / "desktop.log").open("w") as log:
            app = subprocess.Popen([exe, "--user-data-dir=" + str(root / "desktop"),
                                    "--remote-debugging-address=127.0.0.1", f"--remote-debugging-port={port}"],
                                   env=env, stdout=log, stderr=subprocess.STDOUT)
            try:
                with sync_playwright() as pw:
                    check(connect(pw, app, port), title, root / "downloads" if args.export else None)
            finally:
                app.terminate()
                try:
                    app.wait(10)
                except subprocess.TimeoutExpired:
                    app.kill()
                    app.wait()


if __name__ == "__main__":
    main()

