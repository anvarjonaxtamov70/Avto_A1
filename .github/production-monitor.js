'use strict';
const {execFileSync}=require('node:child_process');
const MAX_AGE=48*60*60*1000;
function backupStatus(runs, artifacts, now=Date.now()) {
  const completed=runs.filter(r=>r.status==='completed').sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
  const latest=completed[0];
  if(!latest) return 'No completed backup';
  if(latest.conclusion!=='success') return 'Latest completed backup failed';
  const age=now-Date.parse(latest.created_at);
  if(!Number.isFinite(age)||age<0||age>MAX_AGE) return 'Backup older than 48 hours or invalid timestamp';
  const names=new Set(['avtoa1-db-backup-'+latest.run_number,'avtoa1-db-backup-'+latest.run_number+'-'+latest.run_attempt]);
  const matches=artifacts.filter(a=>names.has(a.name)&&a.expired===false&&Number(a.size_in_bytes)>0);
  if(matches.length!==1) return 'Expected one nonempty encrypted backup artifact';
  return null;
}
function pagesStatus(status,body) {
  return status===200&&body.includes('id="home-products"')&&body.includes('id="searchInput"')?null:'Pages response missing application markers';
}
function releaseStatus(html,expected) {
  const tags=Array.from(html.matchAll(/<meta name="a1-revision" content="([a-f0-9]{40})">/g));
  if(tags.length!==1||tags[0][1]!==expected) return 'Missing or stale Pages revision';
  return null;
}
function coreAsset(html){
  const tags=Array.from(html.matchAll(/<script\b[^>]*\bdata-a1-core="1" src="(assets\/js\/\d+-[a-zA-Z0-9-]+\.[a-f0-9]{10}\.js)"><\/script>/g));
  return tags.length===1?tags[0][1]:null;
}
function adminAsset(html){
  const tags=Array.from(html.matchAll(/<script data-a1-admin="(assets\/js\/admin\.[a-f0-9]{10}\.js)">/g));
  return tags.length===1?tags[0][1]:null;
}
function pageAssets(html){
  const match=html.match(/<script data-store="(assets\/js\/garage\.[a-f0-9]{10}\.js)" data-report="(assets\/js\/stockdesk\.[a-f0-9]{10}\.js)" src="(assets\/js\/entry\.[a-f0-9]{10}\.js)"><\/script>/);
  return match?match.slice(1):[];
}
function assetStatus(path,status,body){
  if(status!==200||!body||!path)return 'Core script unavailable';
  const hash=require('node:crypto').createHash('sha256').update(body).digest('hex').slice(0,10);
  return path.endsWith('.'+hash+'.js')?null:'Core script content mismatch';
}
function workerStatus(status,body) {
  return status===400&&body.includes("u noto'g'ri")?null:'Worker image proxy validation endpoint unexpected';
}
function api(path){return JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));}
async function request(url,check){
  let result='Network request failed';
  for(let i=0;i<3;i++){
    try{
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Cache-Control':'no-cache'}});
      result=check(response.status,await response.text());
      if(!result)return null;
    }catch(_){}
    if(i<2)await new Promise(r=>setTimeout(r,3000));
  }
  return result;
}
async function main(){
  const repo=process.env.GITHUB_REPOSITORY;
  const failures=[];
  const expected=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const root="https://anvarjonaxtamov70.github.io/Avto_A1/";
  let asset,admin,pages;
  const checks=await Promise.all([
    request(root,(status,html)=>{
      const error=pagesStatus(status,html)||releaseStatus(html,expected);
      if(error)return error;
      pages=pageAssets(html);
      if(!pages.length)return 'Garage or reporting module missing';
      admin=adminAsset(html);
      if(!admin)return "Admin script reference missing or ambiguous";
      asset=coreAsset(html);
      return asset?null:'Core script reference missing or ambiguous';
    }),
    request('https://avtoa1bot.anvaraxtamov70.workers.dev/img',workerStatus)
  ]);
  for(const [i,label] of ['Pages','Worker'].entries()){
    if(checks[i])failures.push(label+': '+checks[i]);else console.log(label+': OK');
  }
  if(!checks[0]){
    const results=await Promise.all(pages.map(p=>request(root+p,(status,body)=>assetStatus(p,status,body))));
    if(results.some(Boolean))failures.push('On-demand page integrity failed');
    else console.log('Garage, stockdesk and launcher verified');
    const adminError=await request(root+admin,(status,body)=>assetStatus(admin,status,body));
    if(adminError)failures.push('Admin script verification failed');
    else console.log('Admin asset verified');
    const error=await request(root+asset,(status,body)=>assetStatus(asset,status,body));
    if(error)failures.push(error);
    else console.log('Revision and core asset verified: '+expected);
  }
  try{
    const runs=api('repos/'+repo+'/actions/workflows/backup.yml/runs?per_page=30').workflow_runs;
    const latest=runs.filter(r=>r.status==='completed').sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))[0];
    const artifacts=latest&&latest.conclusion==='success'?api('repos/'+repo+'/actions/runs/'+latest.id+'/artifacts?per_page=100').artifacts:[];
    const problem=backupStatus(runs,artifacts);
    if(problem)failures.push('Backup: '+problem);else console.log('Backup: recent successful run and encrypted artifact metadata found');
  }catch(_){failures.push('Backup: Actions metadata unavailable');}
  for(const failure of failures)console.error('::error::'+failure);
  if(failures.length)process.exitCode=1;
}
module.exports={pageAssets,adminAsset,releaseStatus,coreAsset,assetStatus,backupStatus,pagesStatus,workerStatus};
if(require.main===module)main().catch(()=>{console.error('::error::Production monitor failed');process.exitCode=1;});
