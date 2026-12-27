'use strict';
// Read-only diagnostic. Never print product records, names, image URLs,
// credentials, upstream error bodies or personal information.
const {project,summarize,ENDPOINT,FALLBACK_ENDPOINT}=require('./catalog-diagnostic-core.cjs');
const WORKER='https://avtoa1bot.anvaraxtamov70.workers.dev/public-catalog';
async function probe(url,api){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  const result={source:api?'worker':url===FALLBACK_ENDPOINT?'firebase-oldest':'firebase',state:'unreachable'};
  try{
    const response=await fetch(url,{method:'GET',redirect:'error',signal:controller.signal,headers:{Origin:'https://anvarjonaxtamov70.github.io'}});
    result.http=response.status;
    result.cors=['*','https://anvarjonaxtamov70.github.io'].includes(response.headers.get('access-control-allow-origin'));
    if(!response.ok){result.state='http_error';return result;}
    const cap=2*1024*1024;
    if(Number(response.headers.get('content-length'))>cap){result.state='oversize';return result;}
    const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
    try{
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        bytes+=value.byteLength;
        if(bytes>cap){await reader.cancel();result.state='oversize';return result;}
        text+=decoder.decode(value,{stream:true});
      }
    }finally{reader.releaseLock();}
    result.bytes=bytes;
    let raw;try{raw=JSON.parse(text+decoder.decode());}catch(_){result.state='invalid_json';return result;}
    if(api){
      if(raw?.ok!==true||raw.version!==1||raw.scope!=='selection'||!Array.isArray(raw.items)||raw.items.length>60){result.state='invalid_contract';return result;}
      const keys=['available','categories','code','hot','id','image','name','new','price','promo'].sort().join(',');
      if(!raw.items.every(p=>p&&typeof p==='object'&&Object.keys(p).sort().join(',')===keys)){result.state='invalid_projection';return result;}
      result.visible=raw.items.length;
    }else{
      if(raw!==null&&typeof raw!=='object'){result.state='invalid_shape';return result;}
      Object.assign(result,summarize(raw));
      result.visible=project(raw).length;
    }
    result.state=result.visible?'ready':'empty';
    return result;
  }catch(_){result.state=controller.signal.aborted?'timeout':'unreachable';return result;}
  finally{clearTimeout(timer);}
}
async function main(){
  const results=await Promise.all([probe(ENDPOINT,false),probe(WORKER,true)]);
  if(results[0].state==='empty'&&results[0].rows>=60)results.push(await probe(FALLBACK_ENDPOINT,false));
  const report=results.map(r=>JSON.stringify(r)).join('\n');
  console.log(report);
  if(process.env.GITHUB_STEP_SUMMARY)require('node:fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY,'## Live read-only catalog diagnostic\n\n\`\`\`json\n'+report+'\n\`\`\`\n\nDiagnostic only; no production activation or deployment.\n');
}
module.exports={probe,ENDPOINT,FALLBACK_ENDPOINT};
if(require.main===module)main().catch(()=>{console.error('Diagnostic failed');process.exitCode=1;});
