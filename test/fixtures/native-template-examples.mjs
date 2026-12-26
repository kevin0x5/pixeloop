// Preview briefs and test data. Production template compilation never imports these examples.
export const nativeTemplateExamples={
  'product-pitch':{title:'让照片按主题归档',brief:'演示一款虚构的照片整理工具，用一次操作将散落的照片放进相册。',fields:{
    subject:'照片收件箱',before:'照片待整理',action:'按主题归档',after:'照片已按主题分组',closingLine:'整理你的第一组照片'}},
  'feature-workflow':{title:'从记录到待办',brief:'演示速记工具的操作过程，从一段文字生成分组待办。',fields:{
    subject:'会议记录',before:'待办夹在原文中',action:'提取待办',after:'待办已按主题分组'}},
  'before-after':{title:'把散页整理成册',brief:'比较相同的书稿在整理前后的顺序。',fields:{
    subject:'一份手稿',before:'散页顺序混杂',action:'按章节排序',after:'散页已按章节归位'}},
  'process-explainer':{title:'一本书如何归位',brief:'用分拣示意展示一本书经过感应器，进入接收架。',fields:{
    subject:'图书回架',before:'待还图书进入传送带',after:'图书停在接收架内',
    route:{label:'待还图书',kind:'book',sensor:'识别器',destination:'接收架',otherExit:'待检出口',fixture:'shelf'}}},
  'event-notice':{title:'周末纸上植物展',brief:'发布一则虚构的社区活动预告，保留展览内容和参与信息。',fields:{
    subject:'周末纸上植物展',highlight:'看手绘标本与植物剪影',closingLine:'周六 14:00 · 社区阅览室'}},
  'geometric-story':{title:'光点升起',brief:'同一颗光点从低处缓慢升起，在高处保持稳定。',fields:{
    subject:'一颗光点',before:'贴近地面',action:'缓慢上升',after:'停在高处',path:'rise',shape:'ball',color:'#db872c'}},
  'data-milestone':{title:'图书角的借阅记录',brief:'给一个图书角的虚构演示数据说明读数与口径。',fields:{
    subject:'图书角周借阅量',metric:'128 人次',context:'演示数据 · 本周登记的借阅人次'}},
  'brand-title':{title:'白岸工作室',brief:'给虚构的设计工作室制作一个以品牌名为主的文字片头。',fields:{
    brandName:'白岸工作室',closingLine:'给想法一点空间'}},
  'abstract-mv':{title:'起伏的回声',brief:'用抽象形态演示原创新节奏的引子、展开与收束。',fields:{
    intro:'微光',build:'回响',outro:'渐息'}},
  'lyric-cards':{title:'河面上的灯',brief:'做一段三行原创歌词的音乐字卡。',fields:{
    line1:'风经过空荡的码头',line2:'一盏灯把水面照亮',line3:'天亮前我们慢慢走'}},
};
