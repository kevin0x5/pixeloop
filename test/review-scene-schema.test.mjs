import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readTimeline } from '../runtime/composition-render.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { Invalid } from '../runtime/domain.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';

// Check the subset of JSON Schema used by the registered inputs in these cases.
function schemaError(schema,value,path='$'){
  if(schema.anyOf&&!schema.anyOf.some(branch=>!schemaError(branch,value,path)))return `${path}: no matching variant`;
  if(schema.enum&&!schema.enum.includes(value))return `${path}: not in enum`;
  const type=value===null?'null':Array.isArray(value)?'array':typeof value;
  const types=[schema.type].flat();
  if(schema.type&&!types.includes(type)&&!(types.includes('integer')&&Number.isInteger(value)))return `${path}: incorrect type`;
  if(type==='object'){
    for(const key of schema.required??[]){
      if(!Object.hasOwn(value,key))return `${path}.${key}: required`;
    }
    for(const [key,item] of Object.entries(value)){
      const property=schema.properties?.[key];
      if(!property&&schema.additionalProperties===false)return `${path}.${key}: additional property`;
      if(property){
        const error=schemaError(property,item,`${path}.${key}`);
        if(error)return error;
      }
    }
  }else if(type==='array'){
    if(value.length<schema.minItems||value.length>schema.maxItems)return `${path}: incorrect item count`;
    if(schema.items)for(const [i,item] of value.entries()){
      const error=schemaError(schema.items,item,`${path}[${i}]`);
      if(error)return error;
    }
  }else if(type==='number'&&(value<schema.minimum||value>schema.maximum))return `${path}: outside bounds`;
  return null;
}

function toolsFor(backend){
  const tools=new Map();
  registerCompositionTools({backend,install:(name,_description,schema,run)=>tools.set(name,{schema,run})});
  return tools;
}

const ref=({projectId,revision,versionId})=>({projectId,revision,versionId});
const shot=(id,fields={})=>({id,title:id,frames:48,layout:'title',...fields});
const configured=(id,layout,config,fields)=>shot(id,{layout,[layout]:config,...fields});
const accept=({schema},args)=>assert.equal(schemaError(schema,args),null);

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-scene-schema-'));
  const backend=new NativeComposition({root,chromium:null});
  t.after(async()=>{
    await backend.close();
    await rm(root,{recursive:true,force:true});
  });
  const project=await backend.create({title:'Scene schema review',brief:'Exercise authored layouts',options:{fps:24,resolution:'720p',aspectRatio:'4:5'}});
  const film=({projectId,versionId})=>readTimeline(backend.version(projectId,versionId));
  return {backend,tools:toolsFor(backend),project:ref(project),film};
}

test('registered save schema and handler accept authored visual layout fields and legacy forms',async t=>{
  const {tools,project,film}=await fixture(t);
  const save=tools.get('pixeloop_save_scenes');
  const configs={
    stage3d:{shape:'prism',material:'chrome',kicker:'REFRACTION',subtitle:'Product study',speed:1.75},
    model3d:{kicker:'PARTS',subtitle:'Optical assembly',yawStart:-.6,yawEnd:1.8,pitch:.42,zoom:1.35,explode:.65,
      callouts:[{label:'Lens',sub:'Polished glass',x:.76,y:.3}]},
    device3d:{badge:'DISPLAY',subtitle:'Product display',tilt:9,metrics:[{label:'Refresh',value:'120 Hz'}]},
    iso3d:{subtitle:'Render latency',items:[{label:'Warm',value:15,unit:'ms'},{label:'Cold',value:25,unit:'ms'}]},
    stack3d:{subtitle:'System overview',layers:[{label:'Input',sub:'Frames'},{label:'Output',sub:'Video'}]},
    parallax25d:{world:'gallery',kicker:'DEPTH',subtitle:'Painted backdrop',layers:[{asset:'assets/backdrop.png',depth:.7,opacity:.8}]},
    explainer:{mode:'formula',kicker:'ENERGY',subtitle:'Changing symbols',fromFormula:'E = mv^2/2',toFormula:'E = mc^2',steps:['Track E']},
    adhook:{kicker:'LAUNCH',badge:'BETA',metric:'2×',metricLabel:'Speed',subtitle:'Fast drafts'},
    adoffer:{badge:'INTRO',productName:'Studio',originalPrice:'$49',salePrice:'$29',perks:['Setup included']},
    adproof:{rating:4.7,metric:'94%',metricLabel:'Satisfaction',quote:'This works for our studio.',author:'Film team'},
    adcta:{kicker:'START',button:'Try Studio',subline:'Get the demo',url:'https://example.com/demo',note:'No account needed'},
    screencast:{kicker:'DEMO',badge:'LIVE',subtitle:'Choose Export',steps:[{at:.4,x:.65,y:.35,zoom:1.8,click:true,callout:'Export'}]},
    redline:{kicker:'TUNE',steps:['Spacing','Contrast'],
      before:{headline:'Old dashboard',badge:'New',metrics:[{label:'Users',value:42,delta:'+4'}]},
      after:{headline:'New dashboard',metrics:[{label:'Active users',value:'42',delta:'+4 vs last week'}]}},
    infographic:{kind:'steps',kicker:'WORKFLOW',subtitle:'Studio flow',sketch:true,items:[{label:'Capture',value:'First',sub:'Frames'}]},
    logoreveal:{archetype:'orbit',brandName:'Orbit Studio',tagline:'Make it move',url:'example.com'},
    barrace:{kicker:'MONTHLY ACTIVE',unit:'K',periods:[
      {label:'Jan',values:[{name:'Orbit',value:8},{name:'Studio',value:12}]},
      {label:'Feb',values:[{name:'Orbit',value:14},{name:'Studio',value:10}]},
    ]},
  };
  const scenes=[...Object.entries(configs).map(([layout,config])=>configured(layout,layout,config)),
    configured('calculus','explainer',{mode:'calculus',formula:'f(x) = x^2'}),
    configured('attention','explainer',{mode:'attention',tokens:['Each','Frame','Counts']}),
    configured('neural','explainer',{mode:'neural',layers:[2,4,3],labels:['In','Hidden','Out']}),
    configured('legacy-iso','iso3d',{subtitle:'Pre-existing rows'},{values:[{id:'a',label:'A',value:7,unit:'s'},{label:'B',value:9}]}),
    configured('legacy-race','barrace',{unit:'K'}),
    configured('default-offer','adoffer',{}),
  ];
  const args={...project,scenes};
  accept(save,args);
  const out=await save.run(args);
  const {scenePlan,width,height,fps}=await film(out);
  assert.deepEqual([width,height,fps],[720,900,24]);
  const compiled=Object.fromEntries(scenePlan.scenes.map(s=>[s.id,s]));
  for(const {id,layout,[layout]:config} of scenes){
    assert.partialDeepStrictEqual(compiled[id][layout],config,id);
  }
  assert.deepEqual(compiled['legacy-iso'].iso3d.items,[{label:'A',value:7,unit:'s'},{label:'B',value:9}]);
  assert.ok(compiled['legacy-race'].barrace.periods.length>=2);

  const edit=tools.get('pixeloop_edit_scene');
  const values=[{label:'A',value:8,unit:'ms'},{label:'B',value:9}];
  const editArgs={...ref(out),sceneId:'legacy-iso',patch:{values}};
  accept(edit,editArgs);
  const revised=await film(await edit.run(editArgs));
  assert.deepEqual(revised.scenePlan.scenes.find(s=>s.id==='legacy-iso').iso3d.items,values);
});

test('registered save and edit schemas preserve transitions and backend validation',async t=>{
  const {backend,tools,project,film}=await fixture(t);
  const save=tools.get('pixeloop_save_scenes'),edit=tools.get('pixeloop_edit_scene');
  const object={id:'book',kind:'book',label:'Book',color:'#aabbcc',x:.3,y:.5,size:.16};
  const chart={unit:'s',domain:[0,20]};
  const scenes=[
    shot('start',{transition:'cut',objects:[object]}),
    shot('match',{transition:'match',carry:['book'],objects:[{...object,x:.6}]}),
    shot('chart',{layout:'chart',transition:'blend',blendTail:'hold',chart,values:[{label:'A',value:8},{label:'B',value:12}]}),
    shot('wipe',{transition:'wipe'}),
    shot('zoom',{transition:'zoom'}),
    shot('morph',{transition:'morph'}),
  ];
  const saveArgs={...project,scenes};
  accept(save,saveArgs);
  let version=await save.run(saveArgs);
  let compiled=(await film(version)).scenePlan.scenes;
  assert.deepEqual(compiled.map(s=>s.link.type),scenes.map(s=>s.transition));
  assert.ok(compiled.at(-1).link.frames>0);
  assert.equal(compiled[2].blendTail,'hold');
  for(const {transition} of scenes)accept(edit,{...ref(version),sceneId:'chart',patch:{transition}});
  for(const transition of ['morph','wipe','zoom']){
    const args={...ref(version),sceneId:'chart',patch:{transition,blendTail:null}};
    accept(edit,args);
    version=await edit.run(args);
    compiled=(await film(version)).scenePlan.scenes;
    assert.equal(compiled[2].link.type,transition);
    assert.ok(compiled[2].link.frames>0);
    assert.deepEqual(compiled[2].chart,chart);
  }

  const unexpected=configured('unknown','model3d',{callouts:[{label:'Lens',font:'serif'}]});
  assert.match(schemaError(save.schema,{...ref(version),scenes:[unexpected]}),/callouts\[0\]\.font: additional property/);
  const wrongType=configured('wrong-type','screencast',{steps:[{x:'middle'}]});
  assert.match(schemaError(save.schema,{...ref(version),scenes:[wrongType]}),/steps\[0\]\.x: incorrect type/);
  const invalidStack=configured('empty-label','stack3d',{layers:[{label:' '},{label:'Output'}]});
  const invalidSave={...ref(version),scenes:[...scenes,invalidStack]};
  accept(save,invalidSave);
  await assert.rejects(save.run(invalidSave),error=>error instanceof Invalid&&/stack3d/.test(error.message));

  const unsupported={...ref(version),sceneId:'chart',patch:{stage3d:{shape:'orb'}}};
  assert.match(schemaError(edit.schema,unsupported),/patch\.stage3d: additional property/);
  await assert.rejects(edit.run(unsupported),Invalid);
  assert.deepEqual(ref(await backend.state(project.projectId)),ref(version));
});

test('registered MP4 render forwards the existing render options',async()=>{
  const args={projectId:'project',revision:'revision',versionId:'version',quality:'high',audio:'silent',waitSeconds:3,requireQuality:true};
  const order=[];
  const tools=toolsFor({
    exportLocal:async input=>{assert.equal(input.allowPreview,true);order.push('local');return {path:'preview.mp4',previewOnly:true};},
    render:async input=>{assert.deepEqual(input,args);order.push('render');return {path:'film.mp4'};},
  });
  const render=tools.get('pixeloop_render_editable');
  accept(render,args);
  assert.equal((await render.run(args)).outputPath,'film.mp4');
  const local={...args,requireQuality:false,allowPreview:true};
  accept(render,local);
  const result=await render.run(local);
  assert.equal(result.previewOnly,true);
  assert.equal(result.outputPath,'preview.mp4');
  assert.deepEqual(order,['render','local']);
});
