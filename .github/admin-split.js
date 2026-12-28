'use strict';
const crypto=require('node:crypto');
const ids=['a1-ios26-admin4-js','a1-ios26-admin6-js','a1-ios26-admin8-js','a1-admin-reset-js'];

// This is a delivery optimization. Permissions still belong to Firebase and Worker.
function installAdminLoader(){
  var w=window, d=document, source=d.currentScript.getAttribute('data-a1-admin');
  var pending=null, ready=false, navigating=false;
  function adminUid(){
    try {
      var user=w.firebase.auth().currentUser;
      if(user && user.uid && w.isAdmin() && String(w.currentUser)===String(user.uid)) return String(user.uid);
    }catch(_){}
    return '';
  }
  function load(){
    if(!adminUid()) return Promise.resolve(false);
    if(ready) return Promise.resolve(true);
    if(pending) return pending;
    pending=new Promise(function(resolve){
      var node=d.createElement('script');
      node.src=source;
      node.async=true;
      node.onload=function(){
        ready=w.__a1AdminModules===4;
        if(!ready && w._a1Fault)w._a1Fault('script');
        resolve(ready);
      };
      node.onerror=function(){node.remove();resolve(false);};
      d.head.appendChild(node);
    }).catch(function(){return false;}).then(function(ok){pending=null;return ok;});
    return pending;
  }
  function warn(){
    if(w.showToast)w.showToast("Admin bo‘limi yuklanmadi. Qayta bosing.","warning");
  }
  d.addEventListener('click',function(event){
    var btn=event.target && event.target.closest && event.target.closest('#nav-admin');
    if(!btn){navigating=false;return;}
    var uid=adminUid();
    if(ready && uid)return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(!uid){warn();return;}
    if(navigating)return;
    var intent=navigating={uid:uid};
    load().then(function(ok){
      if(navigating!==intent)return;
      navigating=false;
      if(uid!==adminUid())return;
      if(ok)w.openModal('adminModal');else warn();
    });
  },true);
  try {w.firebase.auth().onAuthStateChanged(function(){if(navigating && navigating.uid!==adminUid())navigating=false;load();});}catch(_){}
  Promise.resolve(w._authReady).then(load,load);
  w.addEventListener('pageshow',load);
  w.addEventListener('online',load);
}

function makeSplit(){
  const chunks=new Map();
  return {
    take(attrs,code){
      const id=(attrs.match(/\bid="([^"]+)"/)||[])[1];
      if(!ids.includes(id))return false;
      if(chunks.has(id)||!code.trim())throw Error('Duplicate or empty admin module '+id);
      chunks.set(id,code);
      return true;
    },
    finish(){
      for(const id of ids)if(!chunks.has(id))throw Error('Missing admin module '+id);
      // A late network response after sign-out must not install admin listeners.
      const body=ids.map((id,i)=>'if(!(done & '+(1<<i)+')){try{\n'+chunks.get(id)+'\n;done|='+(1<<i)+';}catch(e){if(w._a1Fault)w._a1Fault("script");}}').join('\n');
      const code='(function(w){var u=w.firebase.auth().currentUser;if(!u||String(u.uid)!==String(w.currentUser)||!w.isAdmin())return;var done=w.__a1AdminBits||0;\n'+body+'\nw.__a1AdminBits=done;w.__a1AdminModules=done===15?4:0;})(window);';
      const name='assets/js/admin.'+crypto.createHash('sha256').update(code).digest('hex').slice(0,10)+'.js';
      const loader='<script data-a1-admin="'+name+'">('+installAdminLoader.toString()+')();</script>';
      return {code,name,loader};
    }
  };
}
module.exports={makeSplit,ids};
