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
  const checks=await Promise.all([
    request('https://anvarjonaxtamov70.github.io/Avto_A1/',pagesStatus),
    request('https://avtoa1bot.anvaraxtamov70.workers.dev/img',workerStatus)
  ]);
  for(const [i,label] of ['Pages','Worker'].entries()){
    if(checks[i])failures.push(label+': '+checks[i]);else console.log(label+': OK');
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
module.exports={backupStatus,pagesStatus,workerStatus};
if(require.main===module)main().catch(()=>{console.error('::error::Production monitor failed');process.exitCode=1;});
