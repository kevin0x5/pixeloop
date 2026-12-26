import { subjects, operations } from './continuous-direction.mjs';
import { S } from './agents.mjs';
import { adjustmentRanges, editableRoles } from './scene-adjustments.mjs';

const config=(properties,required=[])=>({...S.obj(properties),required});
const {text}=S;
const number={type:'number'};
const flag={type:'boolean'};
const phase={type:'number',minimum:0,maximum:1};
const displayValue={type:['string','number']};
const metricFields={label:text,value:displayValue};
const redlineMetrics=S.list(config({...metricFields,delta:displayValue},['label','value']));
const adjustment=config({
  ...Object.fromEntries(Object.entries(adjustmentRanges).map(([key,[minimum,maximum]])=>[key,{...number,minimum,maximum}])),
  color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
});

// Keep the defaultable fields optional, as in read3dScene.
export const visualSceneFields={
  relief:{enum:['lead','detail','sign'],description:'无素材的品牌标题、要点或片尾使用同一组动态光影片。'},
  continuous:config({motif:{enum:subjects},from:{...number,minimum:0,maximum:1},to:{...number,minimum:0,maximum:1},
    presentation:{oneOf:[
      config({rows:{...S.list(config({label:text,before:text,after:text,unit:text},['label','before','after','unit'])),minItems:1,maxItems:3},
        notes:{...S.list(text),maxItems:2},english:flag},['rows','notes','english']),
      config({source:text,output:text,fields:{...S.list(text),minItems:1,maxItems:3},count:{type:'integer',minimum:2,maximum:6},
        keep:{type:'integer',minimum:1,maximum:5}},['source','output','fields','count','keep'])
    ]},
    rigid:config({count:{type:'integer',minimum:3,maximum:9},arrangement:{enum:['row','tower']},direction:{enum:['left','right']}},['count','arrangement']),
    transfer:config({count:{type:'integer',minimum:2,maximum:7},arrangement:{enum:['line','fork']},
      shape:{enum:['puck','ball']},direction:{enum:['auto','left','right','up','down']}},['count','arrangement','shape']),
    material:{enum:['water','grain']},steps:{...S.list({enum:operations}),minItems:2,maxItems:8},clean:flag,example:{type:'string',maxLength:10}},['motif']),
  adjustments:config(Object.fromEntries(editableRoles.map(role=>[role,adjustment]))),
  holdFrames:{type:'integer',minimum:0,description:'保留镜尾稳态的帧数，须小于当前镜头帧数。'},
  cadence:{...config({
    start:{...number,minimum:0,maximum:1},peak:{...number,minimum:0,maximum:1},end:{...number,minimum:0,maximum:1},
    direction:{enum:['up','down','left','right']},
  },['start','peak','end']),description:'标题排版的运动节奏。start < peak < end 是动作时段内的起动、速度峰值和停稳比例，已扣除镜尾定格。slide 或 reveal 可指定移动方向，push 用于推近。省略时自动安排。'},
  stage3d:config({
    shape:{enum:['knot','orb','prism']},material:{enum:['metal','glass','ceramic','chrome']},
    kicker:text,subtitle:text,speed:number,from:phase,to:phase,pulse:flag,clean:{type:'boolean',description:'隐藏标题，居中拍摄立体主体。'},
  }),
  model3d:config({
    kicker:text,subtitle:text,from:phase,to:phase,yawStart:number,yawEnd:number,pitch:number,zoom:number,explode:number,
    bounce:config({bpm:{...number,minimum:24,maximum:180},firstImpact:{...number,minimum:0},rebound:flag}),
    callouts:S.list(config({label:text,sub:text,x:number,y:number},['label'])),
  }),
  device3d:config({badge:text,subtitle:text,metrics:S.list(config(metricFields,['label','value'])),tilt:number}),
  iso3d:config({
    items:{...S.list(config({label:text,value:{...number,minimum:0},unit:text},['label','value'])),minItems:2,maxItems:7},
    subtitle:text,
  }),
  stack3d:config({
    layers:{...S.list(config({label:text,sub:text},['label'])),minItems:2,maxItems:5},subtitle:text,
  },['layers']),
  parallax25d:config({
    world:{enum:['alpine','cyber','gallery','cosmos']},kicker:text,subtitle:text,
    layers:S.list(config({asset:text,depth:number,opacity:number},['asset'])),
  }),
  explainer:config({
    mode:{enum:['calculus','neural','formula','vector','attention']},kicker:text,subtitle:text,
    formula:text,fromFormula:text,toFormula:text,tokens:S.list(text),steps:S.list(text),
    layers:S.list(number),labels:S.list(text),
    weights:{...S.list({...S.list({...number,minimum:0}),minItems:3,maxItems:8}),minItems:3,maxItems:8},
  }),
  adhook:config({kicker:text,badge:text,metric:text,metricLabel:text,subtitle:text}),
  adoffer:config({badge:text,productName:text,originalPrice:text,salePrice:text,perks:S.list(text)}),
  adproof:config({rating:number,metric:text,metricLabel:text,quote:text,author:text}),
  adcta:config({finish:{enum:['results','records','metrics','documents']},kicker:text,button:text,subline:text,url:text,note:text}),
  screencast:config({
    kicker:text,badge:text,subtitle:text,
    steps:S.list(config({at:number,x:number,y:number,zoom:number,click:flag,callout:text})),
  }),
  redline:config({
    kicker:text,steps:S.list(text),before:config({headline:text,badge:text,metrics:redlineMetrics}),
    after:config({headline:text,metrics:redlineMetrics}),
  }),
  infographic:config({
    kind:{enum:['timeline','funnel','pyramid','quadrant','steps','kpis']},kicker:text,subtitle:text,sketch:flag,
    items:S.list(config({label:text,value:displayValue,sub:text},['label'])),
  }),
  logoreveal:config({
    archetype:{enum:['aperture','monolith','orbit','prism','loop','monogram']},brandName:text,tagline:text,url:text,
  }),
  barrace:config({
    kicker:text,unit:text,
    periods:S.list(config({label:text,values:S.list(config({name:text,value:number},['name','value']))},['label','values'])),
  }),
};
