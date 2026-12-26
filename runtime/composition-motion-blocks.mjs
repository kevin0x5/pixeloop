export const motionBlocks={
  'stay-reveal':{
    title:'逐项入场并留在原位',use:'排版标题、字幕卡、图表标签依次出现。',
    duration:4,terms:['依次','逐个','逐项','逐条','分批','出现','显现','入场','落位','保留','留在','不弹跳','stagger'],
    parameters:{count:4,interval:.3,enter:.44,travel:30},
    before:'内容反复移动，已读过的项目又跳回起点。',
    after:'每项从自身基线下方进入，抵达后保持原位。',
    test:'在末段检查已出现的项目是否全部留下；观众应能读完。',
    code:`window.pixeloopStayReveal=(time,index,{interval=.3,enter=.44,travel=30}={})=>{
  const u=Math.min(1,Math.max(0,(time-index*interval)/Math.max(.001,enter)));
  const progress=u*u*(3-2*u);
  return {opacity:progress,translateY:travel*(1-progress)};
};`,
  },
  'opposed-lanes':{
    title:'双轨反向循环',use:'循环卡片带、双排滚动、展示连续的过程流。',
    duration:4,terms:['两排','双排','两行','双轨','双向','反向','相反','滚动','循环','无缝','流水','opposite','conveyor'],
    parameters:{speed:118,period:840},
    before:'尾部空白或回卷闪跳会暴露循环拼接。',
    after:'两组按相反方向匀速推进，绘制重复副本穿过画框边界。',
    test:'同一轨的位移在周期首尾应相差整周期，连续播放时检查接缝。',
    code:`window.pixeloopOpposedLanes=(time,lane,{speed=118,period=840}={})=>{
  const width=Math.max(1,period);
  const x=-((time*speed*(lane%2?-1:1)%width+width)%width);
  return [x-width,x,x+width];
};`,
  },
};
