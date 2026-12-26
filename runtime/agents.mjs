import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolveModelProfile } from './model-profiles.mjs';

const text = value => [{type:'text',text:value}];
export const S = {
  text: {type:'string'},
  int: {type:'integer'},
  resolution: {type:'integer',enum:[720,1080],description:'Short edge in pixels as a number. Omit to use the brief or project default.'},
  obj: properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false}),
  list: items => ({type:'array',items}),
};
const OUT = {schema:{type:'object',additionalProperties:true},render(_args,value){return text(JSON.stringify(value));}};
export class AgentOutputError extends Error {}

function extractJsonObject(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(candidate.slice(first, last + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return null;
}

function matchesSchemaTopLevel(value, schema) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (Array.isArray(schema?.required)) {
    for (const key of schema.required) {
      if (!Object.hasOwn(value, key)) return false;
    }
  }
  return true;
}

export class Agents {
  constructor(ctx, workspace) {
    this.ctx=ctx;
    this.workspace=workspace;
    mkdirSync(workspace,{recursive:true,mode:0o700});
    this.pending=new Map();
    ctx.on('agent/created',({agent})=>{
      const setup=this.pending.get(agent.id);
      if (!setup) return;
      agent.ctx.tools.restrict({allow:[]});
      if (setup.tool) this.registerShotTool(agent,setup.tool);
    });
  }

  capacity() {
    const runtime=this.ctx.subagents;
    return runtime.config?.maxActiveSubagents?.get?.() ?? 3;
  }

  registerShotTool(agent, tool) {
    let promise;
    agent.ctx.tools.register({
      name:'pixeloop_execute_seconds',
      description:'Produce, self-test and independently verify the bounded one-second tasks belonging to this shot. Call once before reporting the shot complete.',
      parameters:S.obj({direction:S.text}),output:OUT,timeoutMs:900000,
      execute(args,execution) {
        promise ??= tool(args.direction, agent, execution.signal);
        return promise;
      },
    });
  }

  // Headless direct-LLM reviewer handle by default: executes via ctx.llm.stream()
  // with ZERO DSH chat session creation, ZERO sidebar clutter, and ZERO ~/.dsh/sessions writes.
  // Legacy queue jobs that require ctx.subagents pass { interactive: true }.
  async root(signal, { interactive = false } = {}) {
    const profile = resolveModelProfile();
    const llm = this.ctx.llm ?? this.ctx.get?.('llm');
    if (!interactive && typeof llm?.stream === 'function') {
      const id = 'pixeloop-review-' + randomUUID();
      const options = {
        provider: profile.provider,
        model: profile.model,
        maxTokens: profile.maxTokens,
        reasoningEffort: profile.reasoningEffort,
      };
      const agent = {
        id,
        _directLlm: true,
        options,
        session: {
          id,
          requestHeader: () => ({ config: { provider: profile.provider, model: profile.model } }),
        },
      };
      return { agent, dispose: async () => {} };
    }
    return this.ctx.agents.create({
      sessionId:'session-'+randomUUID(), signal, meta:{cwd:this.workspace},
      agentOptions:{provider:profile.provider, model:profile.model, maxTokens:profile.maxTokens, reasoningEffort:profile.reasoningEffort},
      setup(ctx){ctx.tools.restrict({allow:[]});},
    });
  }

  async streamStructured(parent, prompt, schema, signal, images = []) {
    const llm = this.ctx.llm ?? this.ctx.get?.('llm');
    if (typeof llm?.stream !== 'function') throw new AgentOutputError('DSH 模型流接口不可用。');
    const schemaText = JSON.stringify(schema);
    const system = [
      '你是 Pixeloop 的独立结构化审查器。',
      '必须且仅输出一个严格符合下方 JSON Schema 的合法 JSON 对象；不要输出额外前言、解释或非 JSON 文本。',
      `JSON Schema:\n${schemaText}`,
    ].join('\n');

    const runOnce = async (messages) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
      let buf = '';
      let failure = null;
      const stream = llm.stream({
        provider: parent.options.provider,
        model: parent.options.model,
        maxTokens: parent.options.maxTokens ?? 4096,
        ...(parent.options.reasoningEffort && { reasoningEffort: parent.options.reasoningEffort }),
        system,
        messages,
        signal: deadline,
      });
      for await (const chunk of stream) {
        deadline.throwIfAborted();
        if (chunk.type === 'text-delta') {
          buf += chunk.text ?? '';
        } else if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
          failure = chunk.reason.failure ?? { message: '模型请求失败' };
        }
      }
      signal.throwIfAborted();
      if (failure) {
        if (failure.status === 402 || failure.code === 'QUOTA') throw new Error('当前 DSH 模型额度不足。补充额度后可继续制作。');
        if (failure.status === 401 || failure.status === 403) throw new Error('当前 DSH 模型授权不可用，请检查模型设置后继续制作。');
        throw new Error('DSH 模型请求失败' + (Number.isInteger(failure.status) ? '（HTTP ' + failure.status + '）' : '') + '。可从当前进度重试。');
      }
      return buf;
    };

    const userContent = [
      ...text(prompt + '\n请直接输出严格符合 JSON Schema 的单一 JSON 对象。'),
      ...images.map(attachment => ({ type: 'image', attachment })),
    ];
    const firstRaw = await runOnce([{ role: 'user', content: userContent }]);
    const firstParsed = extractJsonObject(firstRaw);
    if (matchesSchemaTopLevel(firstParsed, schema)) {
      return { value: firstParsed, session: parent.id, parent: null, depth: 0 };
    }
    // One concise JSON-repair turn if the model wrapped or missed a required key
    const repairRaw = await runOnce([
      { role: 'user', content: userContent },
      { role: 'assistant', content: text(firstRaw.slice(0, 6000) || '{}') },
      { role: 'user', content: text('上一次输出不是符合 JSON Schema 的有效 JSON 对象。请仅输出修正后的纯 JSON 对象，确保包含所有 required 字段。') },
    ]);
    const repaired = extractJsonObject(repairRaw);
    if (matchesSchemaTopLevel(repaired, schema)) {
      return { value: repaired, session: parent.id, parent: null, depth: 0 };
    }
    throw new AgentOutputError('独立审查未返回符合 Schema 的结构化 JSON 结果。');
  }

  async main(parent, prompt, schema, signal, images=[]) {
    signal.throwIfAborted();
    if (parent?._directLlm) {
      return this.streamStructured(parent, prompt, schema, signal, images);
    }
    let answer;
    const remove=parent.ctx.tools.register({
      name:'pixeloop_submit',
      description:'Return the completed structured Pixeloop main-agent output. Call exactly once.',
      parameters:schema,output:OUT,
      execute(value,execution){
        answer=value;
        execution.concludeTurn();
        return {accepted:true};
      },
    });
    let failure;
    const stopWatching=this.ctx.on('session/event',(session,event)=>{
      if(session.id!==parent.session.id||event.type!=='turn/end')return;
      const reason=event.data?.reason;
      if(reason?.kind==='error')failure=reason.error;
    });
    const abort=()=>parent.cancel({kind:'cancelled'});
    const timer=setTimeout(abort,90000);
    signal.addEventListener('abort',abort,{once:true});
    try {
      await parent.followup({id:randomUUID(),role:'user',
        content:[...text(prompt+'\n用 pixeloop_submit 按参数提交最终结果。'),...images.map(attachment=>({type:'image',attachment}))],source:{kind:'user'}});
      await parent.whenIdle();
      signal.throwIfAborted();
      if(failure){
        if(failure.status===402||failure.code==='QUOTA')throw new Error('当前 DSH 模型额度不足。补充额度后可继续制作。');
        if(failure.status===401||failure.status===403)throw new Error('当前 DSH 模型授权不可用，请检查模型设置后继续制作。');
        throw new Error('DSH 模型请求失败'+(Number.isInteger(failure.status)?'（HTTP '+failure.status+'）':'')+'。可从当前进度重试。');
      }
      if (!answer) throw new AgentOutputError('主 Agent 未提交符合要求的结果。');
      return {value:answer,session:parent.id,parent:null,depth:0};
    } finally {
      stopWatching();
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      remove();
    }
  }

  async child(parent, role, prompt, schema, signal, tool) {
    signal.throwIfAborted();
    const id=randomUUID();
    this.pending.set(id,{tool});
    let activation;
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(tool?900000:90000)]);
    try {
      activation=await this.ctx.subagents.startActivation({
        childId:id,parent,provider:'spawn',delivery:'caller',maxDepth:2,cwd:this.workspace,
        label:`Pixeloop · ${role}`,signal:deadline,outputSchema:schema,
        agentOptions:{maxTokens:4800,reasoningEffort:'off'},
        prompt:text(prompt+'\n完成后调用 structured_output 提交结果。'),
      });
      const cancel=()=>{ void activation.dispose().catch(()=>{}); };
      deadline.addEventListener('abort',cancel,{once:true});
      if (deadline.aborted) cancel();
      try {
        const settled=await activation.result;
        deadline.throwIfAborted();
        if (!settled.structured) throw new AgentOutputError(`${role} 未返回结构化结果。${settled.error?.message ?? ''}`);
        return {value:settled.structured,session:activation.childId,parent:parent.id,depth:tool?1:null,
          usage:settled.usage??null};
      } finally { deadline.removeEventListener('abort',cancel); }
    } finally {
      this.pending.delete(id);
      await activation?.dispose();
    }
  }
}
