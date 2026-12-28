/* older phone browsers (several Chinese-brand built-ins run older Chrome engines) lack a few newer methods; fill them in */
(function(){
  function rc(){while(this.lastChild)this.removeChild(this.lastChild);for(var i=0;i<arguments.length;i++){var a=arguments[i];this.appendChild(a instanceof Node?a:document.createTextNode(String(a)));}}
  [Element.prototype,Document.prototype,DocumentFragment.prototype].forEach(function(p){if(p&&!p.replaceChildren)p.replaceChildren=rc;});
})();
var CAN_RATIO=!!(window.CSS&&CSS.supports&&CSS.supports("aspect-ratio","1/1"));
(function(){
"use strict";
var CFG=window.CARN_CONFIG,FIRST=CFG.first;
var $=function(s){return document.querySelector(s)};
var calm=false;try{calm=matchMedia("(prefers-reduced-motion:reduce)").matches}catch(e){}
function h(tag,props){
  var e=document.createElement(tag),k,v,i,c;
  for(k in (props||{})){v=props[k];if(v==null||v===false)continue;
    if(k==="class")e.className=v;else if(k==="text")e.textContent=v;
    else if(k.slice(0,2)==="on")e.addEventListener(k.slice(2),v);
    else e.setAttribute(k,v===true?"":v);}
  var kids=[].concat.apply([],[].slice.call(arguments,2));
  for(i=0;i<kids.length;i++){c=kids[i];if(c==null||c===false)continue;e.append(c.nodeType?c:document.createTextNode(String(c)));}
  return e;
}

/* ================= bytes and locks ================= */
var te=new TextEncoder(),td=new TextDecoder();
function b64(bytes){var s="",i;bytes=new Uint8Array(bytes);for(i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(s)}
function unb64(s){var b=atob(String(s).replace(/\s/g,"")),a=new Uint8Array(b.length),i;for(i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
function rand(n){var a=new Uint8Array(n);crypto.getRandomValues(a);return a}
function hex(bytes){return [].map.call(new Uint8Array(bytes),function(x){return ("0"+x.toString(16)).slice(-2)}).join("")}
function code(n){return b64(rand(n)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
var PW_ITER=600000,CODE_ITER=2000;
async function keyFrom(secret,salt,iter){
  var km=await crypto.subtle.importKey("raw",te.encode(secret),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt:salt,iterations:iter,hash:"SHA-256"},km,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function seal(secret,obj,iter){
  var salt=rand(16),iv=rand(12),k=await keyFrom(secret,salt,iter);
  var ct=await crypto.subtle.encrypt({name:"AES-GCM",iv:iv},k,te.encode(JSON.stringify(obj)));
  return {salt:b64(salt),iv:b64(iv),ct:b64(ct),iter:iter};
}
async function unseal(secret,box){
  var k=await keyFrom(secret,unb64(box.salt),box.iter);
  var pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(box.iv)},k,unb64(box.ct));
  return JSON.parse(td.decode(pt));
}
/* ---- letterbox: anyone can post a key in, only the account's own devices can take it out ---- */
var EC={name:"ECDH",namedCurve:"P-256"};
async function newPair(){
  var kp=await crypto.subtle.generateKey(EC,true,["deriveKey"]);
  return {pub:await crypto.subtle.exportKey("jwk",kp.publicKey),priv:await crypto.subtle.exportKey("jwk",kp.privateKey)};
}
async function postTo(pubJwk,obj){
  var pub=await crypto.subtle.importKey("jwk",pubJwk,EC,false,[]);
  var eph=await crypto.subtle.generateKey(EC,true,["deriveKey"]);
  var k=await crypto.subtle.deriveKey({name:"ECDH",public:pub},eph.privateKey,{name:"AES-GCM",length:256},false,["encrypt"]);
  var iv=rand(12),ct=await crypto.subtle.encrypt({name:"AES-GCM",iv:iv},k,te.encode(JSON.stringify(obj)));
  return {epk:await crypto.subtle.exportKey("jwk",eph.publicKey),iv:b64(iv),ct:b64(ct),at:Date.now()};
}
async function takeFrom(privJwk,box){
  var priv=await crypto.subtle.importKey("jwk",privJwk,EC,false,["deriveKey"]);
  var epk=await crypto.subtle.importKey("jwk",box.epk,EC,false,[]);
  var k=await crypto.subtle.deriveKey({name:"ECDH",public:epk},priv,{name:"AES-GCM",length:256},false,["decrypt"]);
  return JSON.parse(td.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(box.iv)},k,unb64(box.ct))));
}
var LINK_DAYS=30;
function linkExpiry(box){var m=+(box&&box.made)||0;return m?m+LINK_DAYS*864e5:0;}
function niceDay(ms){return new Date(ms).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"});}
async function inviteId(c){return hex(await crypto.subtle.digest("SHA-256",te.encode("carn-ingli-invite:"+c))).slice(0,24)}

/* ================= GitHub as the filing cabinet ================= */
function repoPath(repo){return "/repos/"+CFG.owner+"/"+repo}
function rawUrl(repo,path,branch){return CFG.raw+"/"+CFG.owner+"/"+repo+"/"+(branch||"main")+"/"+path}
async function api(method,path,body,token){
  var hd={Accept:"application/vnd.github+json"};
  if(token)hd.Authorization="Bearer "+token;
  if(body)hd["Content-Type"]="application/json";
  var r=await fetch(CFG.api+path,{method:method,headers:hd,body:body?JSON.stringify(body):undefined,cache:"no-store"});
  if(!r.ok){var e=new Error("GitHub said "+r.status);e.status=r.status;throw e;}
  return r.status===204?null:r.json();
}
async function rawJson(repo,path,branch){
  var r=await fetch(rawUrl(repo,path,branch)+"?t="+Date.now(),{cache:"no-store"});
  if(r.status===404)return null;
  if(!r.ok){var e=new Error("read "+r.status);e.status=r.status;throw e;}
  return r.json();
}
/* newest copy without signing in: GitHub's plain file address can lag a few minutes behind */
async function freshJson(repo,path){
  try{var f=await getFile(repo,path,null);return f.data;}
  catch(e){return rawJson(repo,path);}
}
async function getFile(repo,path,token){
  try{var j=await api("GET",repoPath(repo)+"/contents/"+path+"?ref=main&t="+Date.now(),null,token);
    return {sha:j.sha,data:JSON.parse(td.decode(unb64(j.content)))};}
  catch(e){if(e.status===404)return {sha:null,data:null};throw e;}
}
function putFile(repo,path,bytes,sha,msg,token){
  var body={message:msg,content:b64(bytes),branch:"main"};if(sha)body.sha=sha;
  return api("PUT",repoPath(repo)+"/contents/"+path,body,token);
}
/* read, change, save; if someone else saved first, read again and redo the change */
/* GitHub can hand back the previous copy for a few seconds after a save */
var LAST={},STALE_MS=20000;
function pause(ms){return new Promise(function(r){setTimeout(r,ms)})}
function isStale(repo,path,sha){var l=LAST[repo+"/"+path];return !!(l&&sha!==l.sha&&Date.now()-l.at<STALE_MS&&l.seen.indexOf(sha)>-1);}
function noteRead(repo,path,sha){var k=repo+"/"+path,l=LAST[k];if(!l)l=LAST[k]={sha:null,at:0,seen:[]};
  if(l.sha&&sha!==l.sha&&Date.now()-l.at>=STALE_MS)l.at=0;}
function noteWrite(repo,path,oldSha,newSha){var k=repo+"/"+path,l=LAST[k]||{seen:[]};
  if(oldSha&&l.seen.indexOf(oldSha)<0)l.seen.push(oldSha);if(l.sha&&l.seen.indexOf(l.sha)<0)l.seen.push(l.sha);
  if(l.seen.length>30)l.seen=l.seen.slice(-30);
  LAST[k]={sha:newSha,at:Date.now(),seen:l.seen};}
async function update(repo,path,blank,fn,msg,token,tries){
  var i,f,d,err,res;
  for(i=0;i<(tries||10);i++){
    f=await getFile(repo,path,token);
    if(isStale(repo,path,f.sha)){await pause(700);continue;}
    d=f.data||JSON.parse(JSON.stringify(blank));
    if(fn(d)===false)return d;
    try{res=await putFile(repo,path,te.encode(JSON.stringify(d,null,1)),f.sha,msg,token);
      noteWrite(repo,path,f.sha,res&&res.content&&res.content.sha);return d;}
    catch(e){err=e;if(e.status!==409&&e.status!==422)throw e;await pause(300+Math.random()*600);}
  }
  throw err||new Error("GitHub is slow to catch up. Try again in a moment.");
}
var BLANK_DATA={v:1,users:{},rsvp:{},there:{},sigs:{},place:{},inks:{},times:{},lines:[],photos:[],challenges:[]};
var BLANK_ADMIN={v:1,walks:{},years:{},requestUrl:""};
function tidyData(d){d=d||{};["users","rsvp","there","sigs","place","inks","times"].forEach(function(k){if(!d[k]||typeof d[k]!=="object")d[k]={}});
  ["lines","photos","challenges"].forEach(function(k){if(!Array.isArray(d[k]))d[k]=[]});return d;}
function tidyAdmin(a){a=a||{};if(!a.years||typeof a.years!=="object")a.years={};if(typeof a.requestUrl!=="string")a.requestUrl="";
  if(!a.walks||typeof a.walks!=="object")a.walks={};
  /* older files held a single date */
  if(a.walk&&a.walk.date){var m=/^(\d{4})-/.exec(a.walk.date);if(m&&!a.walks[m[1]])a.walks[m[1]]={date:a.walk.date,time:a.walk.time||""};}
  delete a.walk;return a;}

/* ================= state ================= */
var S={me:null,data:tidyData(null),admin:tidyAdmin(null),local:{},yearsDirty:false,loaded:false};
try{var saved=JSON.parse(localStorage.getItem("carn-me")||"null");if(saved&&saved.token&&saved.uid)S.me=saved;}catch(e){}
function remember(){try{if(S.me)localStorage.setItem("carn-me",JSON.stringify(S.me));else localStorage.removeItem("carn-me");}catch(e){}}
function realAdmin(){return !!(S.me&&S.me.level==="admin")}
function isAdmin(){return realAdmin()&&!S.asWalker}
function nameOf(id){var u=S.data.users[id];return (u&&u.name)||"A walker"}
function say(el,e){
  var m="That didn't save. Check your signal and try again.";
  if(e&&e.status===401)m="Your sign-in key has expired or been cancelled. Ask an admin for a new link.";
  else if(e&&(e.status===403||e.status===404))m="Your level doesn't allow that.";
  else if(e&&e.message&&!e.status)m=e.message;
  if(el)el.textContent=m;
}

function keyWorks(token){return api("GET",repoPath(CFG.data)+"/contents/data.json?ref=main&t="+Date.now(),null,token).then(function(){return true},function(e){if(e.status===401)return false;throw e;});}
async function writeUserFile(uid,name,password,token,priv,pub){
  var box=await seal(password,{token:token,priv:priv},PW_ITER);box.pub=pub;
  var old=await api("GET",repoPath(CFG.data)+"/contents/users/"+uid+".json?ref=main&t="+Date.now(),null,token).catch(function(){return null});
  await putFile(CFG.data,"users/"+uid+".json",te.encode(JSON.stringify(box)),old&&old.sha,"Sign-in for "+name,token);
}
async function dropLetter(uid,token){
  try{var f=await api("GET",repoPath(CFG.data)+"/contents/keys/"+uid+".json?ref=main&t="+Date.now(),null,token);
    await api("DELETE",repoPath(CFG.data)+"/contents/keys/"+uid+".json",{message:"Key collected",sha:f.sha,branch:"main"},token);}catch(e){}
}
/* has an admin posted this account a replacement key? returns the letter if it holds a working key */
async function readLetter(uid,priv){
  if(!priv)return null;
  var box=await freshJson(CFG.data,"keys/"+uid+".json").catch(function(){return null});
  if(!box||!box.ct)return null;
  var sec;try{sec=await takeFrom(priv,box);}catch(e){return null;}
  if(!sec||!sec.token)return null;
  return {token:sec.token,level:sec.level,at:+box.at||0};
}
async function checkLetterbox(force){
  if(!S.me||!S.me.priv)return false;
  var l=await readLetter(S.me.uid,S.me.priv);
  if(!l||l.token===S.me.token||(!force&&S.me.keyAt&&l.at<=S.me.keyAt))return false;
  if(!(await keyWorks(l.token).catch(function(){return false})))return false;
  S.me.token=l.token;S.me.keyAt=l.at;if(l.level==="admin"||l.level==="walker")S.me.level=l.level;remember();return true;
}
function dayStamp(){var d=new Date();return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2);}
async function noteSeen(){
  if(!S.me)return;var day=dayStamp(),uid=S.me.uid;
  if(S.me.seenDay===day)return;
  try{await update(CFG.data,"seen.json",{v:1,seen:{}},function(d){if(!d.seen||typeof d.seen!=="object")d.seen={};if(d.seen[uid]===day)return false;d.seen[uid]=day;},"Seen",S.me.token);
    if(S.me&&S.me.uid===uid){S.me.seenDay=day;remember();}}catch(e){}
}
function lastOnline(day){
  if(!day)return "Last online: not recorded yet";
  if(day===dayStamp())return "Last online: today";
  var d=parseDay(day);return "Last online: "+(d?d.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}):day);
}
async function load(){
  var tok=S.me&&S.me.token,d,a;
  try{
    if(tok){
      try{var fd=await getFile(CFG.data,"data.json",tok);
        if(isStale(CFG.data,"data.json",fd.sha)){setTimeout(load,4000);return;}
        d=fd.data;}
      catch(e){if(e.status===401){
          if(await checkLetterbox(true).catch(function(){return false}))return load();
          signOut("Your sign-in key has expired or been cancelled. Ask an admin for a new link.");return load();}throw e;}
    }else d=await rawJson(CFG.data,"data.json");
    a=realAdmin()?(await getFile(CFG.site,"admin.json",tok).catch(function(){return {data:null}})).data:null;
    if(!a)a=await rawJson(CFG.site,"admin.json");
    S.data=tidyData(d);S.admin=tidyAdmin(a);S.loaded=true;
    if(S.me&&S.data.users[S.me.uid]&&S.data.users[S.me.uid].removed){signOut("You've been removed from the walk's list.");}
    if(S.me&&S.data.users[S.me.uid]){var lv=S.data.users[S.me.uid].level==="admin"?"admin":"walker";if(lv!==S.me.level){S.me.level=lv;remember();}}
    $("#status").textContent=S.notice||"";$("#status").hidden=!S.notice;
  }catch(e){
    $("#status").hidden=false;$("#status").textContent=S.loaded?"Couldn't refresh just now. What you see may be out of date.":"Couldn't load the photos and plans. Check your signal and reload.";
  }
  renderAll();
}
function signOut(msg){S.me=null;S.asWalker=false;remember();renderAcct();S.notice=msg||"";$("#status").hidden=!msg;$("#status").textContent=msg||"";}

/* ================= summit contours ================= */
function drawContours(){
  var c=$("#contours");if(!c)return;var r=c.getBoundingClientRect(),d=Math.min(window.devicePixelRatio||1,2);
  if(!r.width)return;
  c.width=r.width*d;c.height=r.height*d;
  var x=c.getContext("2d");x.scale(d,d);
  var cx=r.width*0.8,cy=r.height*0.42,max=Math.max(r.width,r.height),i=0,R,t,a,rr,px,py;
  x.strokeStyle="#F7ECD0";
  for(R=9;R<max;R+=11+i*0.9,i++){
    x.beginPath();
    for(t=0;t<=128;t++){a=t/128*Math.PI*2;
      rr=R*(1+0.17*Math.sin(2*a+0.9)+0.09*Math.sin(3*a+R*0.011)+0.05*Math.sin(5*a+2.2+R*0.02));
      px=cx+Math.cos(a)*rr*1.45+R*0.12;py=cy+Math.sin(a)*rr*0.92+R*0.06;
      if(t)x.lineTo(px,py);else x.moveTo(px,py);}
    x.closePath();x.globalAlpha=(i%5===4?0.6:0.3)*Math.max(0.15,1-R/max);x.lineWidth=i%5===4?1.4:0.9;x.stroke();
  }
}

/* ================= the path ================= */
var T=$("#trail"),svg=$("#path"),pBase=$("#p-base"),pProg=$("#p-prog"),pDot=$("#p-dot"),total=0,CX=26;
function nodes(){return [].slice.call(T.querySelectorAll(".node"))}
function layoutTrail(){
  var H=T.offsetHeight,ys=nodes().map(function(n){return n.offsetTop+25}),start=ys.length?ys.shift():0,d="M"+CX+","+start,prev=start,s=1;
  ys.push(H);
  ys.forEach(function(y){
    var gap=y-prev,n=Math.max(1,Math.round(gap/190)),step=gap/n,j,a,b,amp=Math.min(15,step/5);
    for(j=0;j<n;j++){a=prev+step*j;b=a+step;
      d+=" C"+(CX+s*amp)+","+(a+step/3)+" "+(CX+s*amp)+","+(b-step/3)+" "+CX+","+b;s=-s;}
    prev=y;
  });
  svg.setAttribute("height",H);svg.setAttribute("width",56);svg.setAttribute("viewBox","0 0 56 "+H);
  pBase.setAttribute("d",d);pProg.setAttribute("d",d);
  total=pProg.getTotalLength();pProg.style.strokeDasharray=total+" "+total;
  onScroll();
}
var chipNow="",chipSig="";
function onScroll(){
  if(!total)return;
  var top=T.getBoundingClientRect().top,H=T.offsetHeight,y=Math.max(0,Math.min(H,window.innerHeight*0.45-top));
  var lo=0,hi=total,i,m;for(i=0;i<18;i++){m=(lo+hi)/2;if(pProg.getPointAtLength(m).y<y)lo=m;else hi=m;}
  var p=pProg.getPointAtLength(lo);
  pProg.style.strokeDashoffset=total-lo;pDot.setAttribute("cx",p.x);pDot.setAttribute("cy",p.y);
  var cur=null;nodes().forEach(function(n){if(n.offsetTop-40<=y)cur=n});
  var first=nodes()[0],id=cur?cur.id:(first?first.id:"");
  if(id!==chipNow){chipNow=id;markChip();}
}
var tick=false;
window.addEventListener("scroll",function(){if(tick)return;tick=true;requestAnimationFrame(function(){tick=false;onScroll()})},{passive:true});
var rz;window.addEventListener("resize",function(){clearTimeout(rz);rz=setTimeout(function(){drawContours();layoutTrail()},120)});
try{new ResizeObserver(function(){clearTimeout(rz);rz=setTimeout(layoutTrail,60)}).observe(T)}catch(e){}
try{if(document.fonts&&document.fonts.ready)document.fonts.ready.then(layoutTrail)}catch(e){}
function go(id){var el=document.getElementById(id);if(el)el.scrollIntoView({behavior:calm?"auto":"smooth",block:"start"})}
function renderChips(){
  var ns=nodes(),sig=ns.map(function(n){return n.id+n.dataset.chip}).join();
  if(sig===chipSig)return;chipSig=sig;
  var nav=$("#chips");
  nav.replaceChildren.apply(nav,ns.map(function(n){
    return h("button",{type:"button","data-to":n.id,text:n.dataset.chip,"aria-label":n.dataset.long||n.dataset.chip,onclick:function(){go(n.id)}});
  }));
  markChip();
}
function markChip(){
  var nav=$("#chips");
  [].forEach.call(nav.children,function(b){
    var on=b.dataset.to===chipNow;
    if(on)b.setAttribute("aria-current","true");else b.removeAttribute("aria-current");
    if(on)nav.scrollTo({left:b.offsetLeft-nav.clientWidth/2+b.offsetWidth/2,behavior:calm?"auto":"smooth"});
  });
}
$("#up").addEventListener("click",function(){window.scrollTo({top:0,behavior:calm?"auto":"smooth"})});

/* ================= next walk ================= */
function parseDay(s){var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||"");return m?new Date(+m[1],+m[2]-1,+m[3]):null}
function today(){var t=new Date();return new Date(t.getFullYear(),t.getMonth(),t.getDate())}
/* each year's walk has a date: the one an admin set, or 1 December until they do */
function walkOf(y){
  var w=S.admin.walks[y];
  if(w&&parseDay(w.date))return {year:y,date:w.date,time:/^\d\d:\d\d$/.test(w.time||"")?w.time:"",set:true};
  return {year:y,date:y+"-12-01",time:"",set:false};
}
/* the next walk is the first one whose day has not arrived; from midnight on its day it is an event, and the following year's takes over */
function walk(){
  var t=today(),y=t.getFullYear()-1,i,w;
  for(i=0;i<5;i++,y++){w=walkOf(y);if(parseDay(w.date)>t)return w;}
  return w;
}
function daysTo(){return Math.round((parseDay(walk().date)-today())/864e5)}
function hostYear(){return walk().year}
/* the next walk stays out of sight until 1 October of its year (admins still see it, to set the date) */
function nextHidden(){var y=hostYear();return !yearList().some(isWalkDay)&&Date.now()<new Date(y,9,1).getTime();}
function isWalkDay(y){return walkOf(y).date===dayStamp()}
function renderWalk(){
  var w=walk(),d=parseDay(w.date),count=$("#count"),who=$("#who"),days=daysTo();
  count.replaceChildren();who.replaceChildren();
  count.append(h("b",{text:days}),h("span",{text:days===1?"day to go":"days to go"}));
  $("#when").textContent=d.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"})+(d.getFullYear()!==w.year||d.getFullYear()!==today().getFullYear()?" "+d.getFullYear():"");
  $("#meet").textContent=(w.set?"":"Date to be confirmed \u00b7 ")+(w.time?w.time+" \u00b7 ":"")+"Start @ The Llwyn";
  var mine=S.me&&S.data.rsvp[S.me.uid]&&S.data.rsvp[S.me.uid].for===w.date?S.data.rsvp[S.me.uid].status:null;
  $("#rsvp").hidden=!S.me;
  document.querySelectorAll("[data-rsvp]").forEach(function(b){b.setAttribute("aria-pressed",String(b.dataset.rsvp===mine))});
  var g={in:[],maybe:[],out:[]},k,r;
  for(k in S.data.rsvp){r=S.data.rsvp[k];if(r&&r.for===w.date&&g[r.status])g[r.status].push(nameOf(k));}
  [["in","In"],["maybe","Maybe"],["out","Can't make it"]].forEach(function(p){
    if(g[p[0]].length)who.append(h("p",{},h("b",{text:p[1]+" ("+g[p[0]].length+"): "}),g[p[0]].sort().join(", ")));
  });
}
async function saveData(fn,msg,el){
  if(!S.me)return;
  try{S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){tidyData(d);return fn(d)},msg,S.me.token));}
  catch(e){say(el,e);if(e.status===401)signOut();}
  renderAll();
}
async function saveAdmin(fn,msg,el){
  if(!isAdmin())return false;
  try{S.admin=tidyAdmin(await update(CFG.site,"admin.json",BLANK_ADMIN,function(a){tidyAdmin(a);return fn(a)},msg,S.me.token));renderAll();return true;}
  catch(e){say(el,e);renderAll();return false;}
}
document.querySelectorAll("[data-rsvp]").forEach(function(b){
  b.addEventListener("click",function(){
    if(!S.me)return;
    var uid=S.me.uid,date=walk().date,st=b.dataset.rsvp,clear=b.getAttribute("aria-pressed")==="true";
    b.disabled=true;
    saveData(function(d){if(clear)delete d.rsvp[uid];else d.rsvp[uid]={status:st,for:date,at:Date.now()};},
      "Walk reply",$("#meet")).then(function(){b.disabled=false});
  });
});
function openWalkForm(){
  var w=walk(),n=walkOf(w.year+1);
  $("#walk-l1").textContent=w.year+" walk";$("#walk-l2").textContent=(w.year+1)+" walk (optional)";
  $("#walk-date").value=w.set?w.date:"";$("#walk-time").value=w.set?w.time:"";
  $("#walk-date2").value=n.set?n.date:"";$("#walk-time2").value=n.set?n.time:"";
  $("#walk-note").textContent=(w.set?"":"No date set yet, so the countdown is running to 1 December. ")+
    "From midnight on the day, the walk opens for \"I was there\" and photos, and the "+(w.year+1)+" countdown starts. If you leave "+(w.year+1)+" blank it counts down to 1 December "+(w.year+1)+". Changing a date clears the replies for that walk.";
  $("#walk-form").dataset.year=w.year;
  $("#walk-form").hidden=false;go("y"+hostYear());
  setTimeout(function(){try{$("#walk-date").focus({preventScroll:true})}catch(e){}},calm?0:450);
}
function closeWalkForm(){$("#walk-form").hidden=true;if(document.activeElement)document.activeElement.blur();S.yearsDirty=false;renderYears();}
$("#walk-cancel").addEventListener("click",closeWalkForm);
$("#walk-form").addEventListener("submit",function(ev){
  ev.preventDefault();
  var v=$("#walk-date").value,t=$("#walk-time").value||"",v2=$("#walk-date2").value,t2=$("#walk-time2").value||"",d=parseDay(v);if(!d)return;
  if(v2&&parseDay(v2)<=d){$("#walk-note").textContent="The following year's walk has to come after this one.";return;}
  /* the walk being edited; a date in an earlier calendar year belongs to that year's walk */
  var y=Math.min(+this.dataset.year||hostYear(),d.getFullYear());
  saveAdmin(function(a){a.walks[y]={date:v,time:t};if(parseDay(v2))a.walks[y+1]={date:v2,time:t2};else delete a.walks[y+1];},"Set the walk dates",$("#meet")).then(function(ok){if(ok)closeWalkForm()});
});

/* ================= the years ================= */
function photosOf(y){return S.data.photos.filter(function(p){return p.year===y}).sort(function(a,b){return (a.at||0)-(b.at||0)})}
function linesOf(y){return S.data.lines.filter(function(l){return l.year===y}).sort(function(a,b){return (a.at||0)-(b.at||0)})}
function wentOf(y){var a=[],k;for(k in S.data.there)if(Array.isArray(S.data.there[k])&&S.data.there[k].indexOf(y)>-1)a.push(k);return a}
function yearList(){
  var now=new Date().getFullYear(),set={},y,k;
  var host=hostYear();
  for(y=FIRST;y<=host;y++)set[y]=1;
  S.data.photos.forEach(function(p){if(p.year)set[p.year]=1});
  S.data.lines.forEach(function(l){if(l.year)set[l.year]=1});
  for(k in S.data.there)(S.data.there[k]||[]).forEach(function(v){set[v]=1});
  return Object.keys(set).map(Number).filter(function(v){return v>1900&&v<=host}).sort(function(a,b){return b-a});
}
function photoSrc(p){return S.local[p.id]||rawUrl(CFG.data,p.file)}
function renderYears(){
  var box=$("#years"),ae=document.activeElement;
  if(M&&M.live){S.yearsDirty=true;return;}
  if(box.contains(ae)&&ae.tagName==="INPUT"&&ae.type!=="file"&&ae.type!=="range"){S.yearsDirty=true;return;}
  var keep={};box.querySelectorAll(".strip").forEach(function(s){keep[s.dataset.y]=s.scrollLeft});
  var now=new Date().getFullYear(),host=hostYear(),walkEl=$("#walk"),wxEl=$("#wx"),dt=daysTo(),ahead=true;
  var me=S.me,adm=isAdmin();
  var order=yearList(),todayY=order.filter(isWalkDay)[0],hideNext=nextHidden();
  if(hideNext&&!adm){order=order.filter(function(y){return y!==host});
    /* keep the walk details and forecast in their hidden holder so nothing that updates them goes missing */
    var park=$("#walk-park");if(park){if(walkEl)park.appendChild(walkEl);if(wxEl)park.appendChild(wxEl);}}
  if(todayY){order=[todayY].concat(order.filter(function(y){return y!==todayY}));}
  document.body.classList.toggle("walkday",!!todayY);snow(!!todayY);
  box.replaceChildren.apply(box,order.map(function(y){
    var ph=photosOf(y),ln=linesOf(y),went=wentOf(y),title=(S.admin.years[y]&&S.admin.years[y].note)||"",msg=h("p",{class:"small muted",role:"status",id:"up-msg-"+y,text:UPMSG[y]||""});
    var iWent=me&&went.indexOf(me.uid)>-1,ago=now-y;
    var isHost=y===host,tag=isHost&&ahead?"Next walk":isWalkDay(y)?"Today":y===FIRST?"Where it started":ago===0?"This year":ago===1?"Last year":ago>1?ago+" years ago":"";
    var strip=ph.length?h("div",{class:"strip","data-y":y,tabindex:"0",role:"group","aria-label":"Photos from "+y,
        onkeydown:function(e){if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();this.scrollBy({left:(e.key==="ArrowRight"?1:-1)*this.clientWidth*0.8,behavior:calm?"auto":"smooth"});}}},
      ph.map(function(p,i){
        var tilt=((prng("photo:"+p.id)()*2-1)*4.5).toFixed(1);
        var b=h("button",{type:"button",style:"transform:rotate("+tilt+"deg)","aria-label":"Open photo "+(i+1)+" of "+ph.length+" from "+y,onclick:function(){if(!b.classList.contains("gone"))openLb(y,i)}});
        var im=h("img",{src:photoSrc(p),alt:"Carn Ingli walk, "+y,loading:"lazy"});
        im.addEventListener("error",function(){b.classList.add("gone");b.replaceChildren("Photo unavailable")});
        var canEdit=!!(me&&(adm||p.by===me.uid));
        b.append(im,h("span",{class:"cap-by","aria-hidden":"true"},h("span",{text:p.by?nameOf(p.by):""}),canEdit?h("span",{class:"cap-edit",text:me&&p.by===me.uid?"Yours \u00b7 tap to edit":"Tap to edit"}):null));
        if(p.by)b.setAttribute("aria-label","Open photo "+(i+1)+" of "+ph.length+" from "+y+", added by "+nameOf(p.by));
        return b;
      })):isHost&&ahead?null:h("p",{class:"blank",text:isWalkDay(y)?"No photos yet today."+(me?" Add the first one.":""):"No photos from "+y+" yet."+(me?" Somebody must have one on their phone.":"")});
    var file=h("input",{type:"file",accept:"image/*",multiple:true,hidden:true,id:"file-"+y,"aria-label":"Add photos to "+y,
      onchange:function(){upload(y,this.files,msg);this.value="";}});
    var slot=h("div",{});
    function ask(id,label,value,max,save){
      var inp=h("input",{type:"text",id:id,maxlength:String(max),"aria-label":label,placeholder:label});inp.value=value;
      var sb=h("button",{class:"btn solid",type:"submit",text:"Save"});
      slot.replaceChildren(h("form",{onsubmit:function(e){e.preventDefault();var v=inp.value.trim();sb.disabled=true;S.yearsDirty=false;inp.blur();save(v);}},
        inp,h("div",{class:"row"},sb,
          h("button",{class:"btn quiet",type:"button",text:"Cancel",onclick:function(){S.yearsDirty=false;inp.blur();renderYears()}}))));
      inp.focus();
    }
    var isToday=y===todayY,wd=isToday?walkOf(y):null,inNames=[];
    if(isToday){for(var rk in S.data.rsvp){var rr=S.data.rsvp[rk];if(rr&&rr.for===wd.date&&rr.status==="in")inNames.push(nameOf(rk));}inNames.sort();}
    return h("article",{class:"node year"+(ph.length?" has":"")+(isToday?" today":""),id:"y"+y,"data-chip":isToday?"Today":isHost&&ahead?"Next":"’"+String(y).slice(2),"data-long":String(y)},
      h("p",{class:"label ago",text:tag}),
      isHost&&hideNext?h("p",{class:"hidden-note",text:"Only admins can see this until 1 October "+y+"."}):null,
      isToday?h("p",{class:"today-h",text:"Walk day"}):null,
      h("h3",{text:y}),
      isToday?h("p",{class:"today-when",text:(wd.time?wd.time+" \u00b7 ":"")+"Start @ The Llwyn"}):null,
      isToday&&inNames.length?h("p",{class:"today-in"},h("b",{text:"Walking today ("+inNames.length+"): "}),inNames.join(", ")):null,
      isHost?walkEl:null,
      title?h("p",{class:"title",text:title}):null,
      strip,
      chalsEl(y),
      y===(todayY||host)?wxEl:null,
      timesEl(y,isToday),
      ln.length?h("ul",{class:"lines"},ln.map(function(l){
        var del=null,armed=false;
        if(me&&(adm||l.by===me.uid))del=h("button",{class:"link",type:"button",text:"Delete",onclick:function(){
          if(!armed){armed=true;this.textContent="Delete for everyone?";return;}
          saveData(function(d){d.lines=d.lines.filter(function(x){return x.id!==l.id})},"Delete a line",msg);}});
        return h("li",{},h("q",{text:String(l.text||"")}),h("p",{class:"by label"},h("span",{text:nameOf(l.by)}),del));
      })):null,
      went.length?wallEl(y):null,

      M&&M.y===y&&me?moveControls(y,msg):null,
      slot,
      me&&!(M&&M.y===y)?h("div",{class:"row"},
        !(isHost&&ahead)?h("button",{class:"btn",type:"button","aria-pressed":String(!!iWent),text:"I was there",onclick:function(){
          var btn=this;
          function tick(sig){btn.disabled=true;S.hintYear=iWent?null:y;
            var want=!iWent;
            saveData(function(d){var a=Array.isArray(d.there[me.uid])?d.there[me.uid]:[],i=a.indexOf(y);
              if(sig)d.sigs[me.uid]=sig;
              if(!d.place[y]||typeof d.place[y]!=="object")d.place[y]={};
              if(want&&i<0){var L=wallLayout(d,y,me.uid);a.push(y);
                d.place[y][me.uid]=autoPlace(L.taken,wallHeight(L.ids.length+1,0),me.uid+":"+y+":"+Date.now());}
              else if(!want){while((i=a.indexOf(y))>-1)a.splice(i,1);delete d.place[y][me.uid];}
              d.there[me.uid]=a.sort();},want?"I was there "+y:"Remove I was there "+y,msg);}
          if(!iWent&&!S.data.sigs[me.uid])openSign(tick);else tick(null);}}):null,
        isHost&&dt>0?null:h("button",{class:"btn",type:"button",text:"Add photos",onclick:function(){file.click()}}),
        file):null,
      msg);
  }));
  box.querySelectorAll(".strip").forEach(function(s){if(keep[s.dataset.y])s.scrollLeft=keep[s.dataset.y];dragScroll(s);});
  /* while the next walk is hidden, everyone else gets a "coming soon" in its place */
  if(hideNext&&!adm)box.insertBefore(h("article",{class:"node year soon",id:"y"+host,"data-chip":"’"+String(host).slice(2),"data-long":String(host)},
    h("p",{class:"label ago",text:"Next walk"}),
    h("h3",{text:host}),
    h("p",{class:"soon-t",text:"Coming soon"})),box.firstChild);
  var arts=box.querySelectorAll("article.node");
  /* one quiet tip, just above the first past walk, for anyone who has signed */
  if(S.me&&S.data.sigs[S.me.uid]&&arts.length>1){
    box.insertBefore(h("p",{class:"sig-tip",id:"sig-tip",text:"Tap and hold to edit your signature"}),arts[1]);}
  if(arts.length>1&&!arts[0].classList.contains("soon")){var more=h("a",{class:"hint more",href:"#"+($("#sig-tip")?"sig-tip":arts[1].id),"aria-label":"Scroll down to past walks"});arts[0].appendChild(more);more.innerHTML='<span>Past walks</span><svg viewBox="0 0 24 14" width="22" height="13" aria-hidden="true"><path d="M2 2l10 10L22 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';}
  renderChips();layoutTrail();atTop();
  if($("#chal-dlg")&&$("#chal-dlg").open)renderChals();
}
$("#years").addEventListener("focusout",function(){setTimeout(function(){if(S.yearsDirty){S.yearsDirty=false;renderYears();}},0)});

function shrink(file){
  var MAX=1600;
  return createImageBitmap(file).then(function(bm){
    var s=Math.min(1,MAX/Math.max(bm.width,bm.height)),c=document.createElement("canvas");
    c.width=Math.round(bm.width*s);c.height=Math.round(bm.height*s);
    c.getContext("2d").drawImage(bm,0,0,c.width,c.height);
    return new Promise(function(res,rej){c.toBlob(function(b){b?res(b):rej(new Error("encode"))},"image/jpeg",0.82)});
  });
}
/* each photo goes on the list as soon as it's uploaded, so an interrupted upload keeps what it finished */
var UPLOADING=0,UPMSG={};
window.addEventListener("beforeunload",function(e){if(UPLOADING){e.preventDefault();e.returnValue="";}});
async function upload(y,files,msg0){
  var msg={set textContent(t){UPMSG[y]=t;var el=document.getElementById("up-msg-"+y);if(el){el.textContent=t;el.className="small muted";}},get textContent(){return UPMSG[y]||""}};
  function sayUp(e){var el=document.getElementById("up-msg-"+y);if(el)say(el,e);UPMSG[y]=el?el.textContent:"";}
  var list=[].slice.call(files||[]);if(!list.length||!S.me)return;
  var me=S.me,done=0,bad=0,failed=false,i,blob,id,path,put;
  UPLOADING++;
  try{
    for(i=0;i<list.length;i++){
      msg.textContent="Uploading "+(i+1)+" of "+list.length+"\u2026 keep this page open until it says done.";
      try{blob=await shrink(list[i]);}catch(e){bad++;continue;}
      id=hex(rand(6));path="photos/"+y+"/"+id+".jpg";
      try{put=await putFile(CFG.data,path,await blob.arrayBuffer(),null,"Photo for "+y,me.token);}
      catch(e){sayUp(e);failed=true;break;}
      var p={id:id,year:y,file:path,by:me.uid,at:Date.now()};
      try{
        S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){tidyData(d);if(d.photos.some(function(x){return x.id===id}))return false;d.photos.push(p);},
          "Add a photo to "+y,me.token,30));
      }catch(e){
        /* couldn't list it: take the file back off so nothing is left stranded */
        try{await api("DELETE",repoPath(CFG.data)+"/contents/"+path,{message:"Undo photo for "+y,sha:put.content.sha,branch:"main"},me.token);}catch(x){}
        sayUp(e);failed=true;if(e.status===401)signOut();break;
      }
      S.local[id]=URL.createObjectURL(blob);done++;
      renderAll();
    }
  }finally{UPLOADING--;}
  var t=done?"Done: "+done+" photo"+(done===1?"":"s")+" added.":"";
  if(bad)t+=(t?" ":"")+bad+" couldn't be read. Try JPEG or PNG for those.";
  if(failed)t+=(t?" ":"")+"The rest didn't upload. Try those again.";
  msg.textContent=t;
  if(!failed&&!bad&&done)setTimeout(function(){if(msg.textContent===t)msg.textContent="";},6000);
}

/* ================= photo viewer ================= */
var LB={y:0,i:0,armed:false,sig:""},strip=$("#lb-strip"),lbScroll;
function lbSlides(ph){
  var sig=LB.y+":"+ph.map(function(p){return p.id}).join(",");
  if(sig===LB.sig)return;LB.sig=sig;
  strip.replaceChildren.apply(strip,ph.map(function(p,i){
    return h("div",{class:"pic"},h("img",{src:photoSrc(p),alt:"Carn Ingli walk, "+LB.y+", photo "+(i+1)+" of "+ph.length,loading:Math.abs(i-LB.i)<2?"eager":"lazy",decoding:"async"}));}));
}
function lbGo(smooth){strip.scrollTo({left:LB.i*strip.clientWidth,behavior:smooth&&!calm?"smooth":"auto"});}
function showLb(smooth){
  var ph=photosOf(LB.y);if(!ph.length){$("#lb").close();return;}
  LB.i=(LB.i+ph.length)%ph.length;lbSlides(ph);lbGo(smooth);lbCap();
}
function lbCap(){
  var ph=photosOf(LB.y),p=ph[LB.i];if(!p)return;
  $("#lb-cap").textContent=LB.y+" · "+(LB.i+1)+" of "+ph.length+(p.by?" · added by "+(S.me&&p.by===S.me.uid?"you":nameOf(p.by)):"");
  $("#lb-prev").disabled=$("#lb-next").disabled=ph.length<2;
  LB.armed=false;$("#lb-del").textContent="Delete photo";
  var mine=!!(S.me&&(isAdmin()||p.by===S.me.uid)),sel=$("#lb-year");
  $("#lb-del").hidden=!mine;$("#lb-move").hidden=!mine;
  if(mine){sel.replaceChildren.apply(sel,yearList().map(function(y){return h("option",{value:y,text:y})}));sel.value=String(LB.y);sel.disabled=false;}
}
/* swiping between photos: work out which one is showing once the scroll settles */
strip.addEventListener("scroll",function(){clearTimeout(lbScroll);lbScroll=setTimeout(function(){
  var w=strip.clientWidth;if(!w)return;var i=Math.round(strip.scrollLeft/w);
  if(i!==LB.i&&i>=0&&i<photosOf(LB.y).length){LB.i=i;lbCap();}},90)},{passive:true});
window.addEventListener("resize",function(){if($("#lb").open)lbGo(false)});
dragScroll(strip,function(dx,s0){var n=photosOf(LB.y).length,w=strip.clientWidth||1,i0=Math.round(s0/w);
  var i=Math.abs(dx)>w*0.12?i0+(dx<0?1:-1):i0;LB.i=Math.max(0,Math.min(n-1,i));lbGo(true);lbCap();});
$("#lb-year").addEventListener("change",async function(){
  var sel=this,to=parseInt(sel.value,10),p=photosOf(LB.y)[LB.i];
  if(!p||!S.me||!to||to===LB.y)return;
  sel.disabled=true;
  await saveData(function(d){d.photos.forEach(function(x){if(x.id===p.id)x.year=to})},"Move a photo to "+to,$("#lb-cap"));
  var i=photosOf(to).findIndex(function(x){return x.id===p.id});
  if(i>-1){LB.y=to;LB.i=i;}
  if($("#lb").open)showLb();
});
function openLb(y,i){LB.y=y;LB.i=i;LB.sig="";$("#lb").showModal();showLb();try{history.pushState({lb:1},"")}catch(e){}}
/* the phone's back button closes the photo instead of leaving the site */
window.addEventListener("popstate",function(){if($("#lb").open)$("#lb").close();});
$("#lb").addEventListener("close",function(){try{if(history.state&&history.state.lb)history.back();}catch(e){}});
$("#lb-prev").addEventListener("click",function(){LB.i--;showLb(true)});
$("#lb-next").addEventListener("click",function(){LB.i++;showLb(true)});
$("#lb-x").addEventListener("click",function(){$("#lb").close()});
$("#lb").addEventListener("keydown",function(e){if(e.key==="ArrowLeft"){e.preventDefault();LB.i--;showLb(true)}if(e.key==="ArrowRight"){e.preventDefault();LB.i++;showLb(true)}});
$("#lb-del").addEventListener("click",async function(){
  var b=this;if(!LB.armed){LB.armed=true;b.textContent="Delete for everyone?";return;}
  var p=photosOf(LB.y)[LB.i];if(!p||!S.me)return;
  b.disabled=true;
  await saveData(function(d){d.photos=d.photos.filter(function(x){return x.id!==p.id})},"Delete a photo",$("#lb-cap"));
  try{var meta=await api("GET",repoPath(CFG.data)+"/contents/"+p.file+"?ref=main",null,S.me.token);
    await api("DELETE",repoPath(CFG.data)+"/contents/"+p.file,{message:"Delete a photo",sha:meta.sha,branch:"main"},S.me.token);}catch(e){}
  b.disabled=false;if($("#lb").open)showLb();
});

/* ================= roll of honour ================= */
/* walks that have happened: every year on the timeline except one still to come */
function walksSoFar(){
  var host=hostYear();
  return yearList().filter(function(y){return y<host}).length;
}
/* a little crown for whoever has the most summits (all of them, if it's a tie) */
function crown(){var w=document.createElement("span");w.className="crown";w.setAttribute("role","img");w.setAttribute("aria-label","Most summits");
  w.innerHTML='<svg viewBox="0 0 24 18" width="20" height="15" aria-hidden="true"><path d="M2 15 L3.5 4 L8.5 9 L12 2 L15.5 9 L20.5 4 L22 15 Z" fill="#F2C14E" stroke="#111" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="2.4" r="1.6" fill="#F0222B" stroke="#111" stroke-width="1"/></svg>';return w;}
function renderRoll(){
  var rows=[],k,n,seen={};
  for(k in S.data.users){if(S.data.users[k].removed)continue;n=(S.data.there[k]||[]).length;rows.push({id:k,n:n,name:nameOf(k)});seen[k]=1;}
  for(k in S.data.there){n=(S.data.there[k]||[]).length;if(n&&!seen[k])rows.push({id:k,n:n,name:nameOf(k)});}
  rows.sort(function(a,b){return b.n-a.n||a.name.localeCompare(b.name)});
  var total=walksSoFar();rows.forEach(function(r){if(r.n>total)total=r.n});
  $("#roll-empty").hidden=!!rows.length;
  $("#roll").replaceChildren.apply($("#roll"),rows.map(function(r){
    var st=h("span",{class:"stones","aria-hidden":"true"});for(var i=0;i<r.n;i++)st.append(h("i"));
    var top=r.n&&r.n===rows[0].n;
    return h("li",{class:top?"lead":null},h("span",{class:"nm"},top?crown():null,r.name),st,h("span",{class:"n","aria-label":r.n+" of "+total+" summits",text:r.n+"/"+total}));
  }));
}


/* ---- click and drag to scroll photos with a mouse; touch keeps the phone's own swipe ---- */
function dragScroll(el,onEnd){
  if(!el||el._drag)return;el._drag=true;el.classList.add("draggable");
  var down=false,moved=false,x0=0,s0=0,id=null,snap="";
  el.addEventListener("pointerdown",function(e){
    if(e.pointerType!=="mouse"||e.button!==0)return;
    down=true;moved=false;x0=e.clientX;s0=el.scrollLeft;id=e.pointerId;
  });
  el.addEventListener("pointermove",function(e){
    if(!down||e.pointerId!==id)return;var dx=e.clientX-x0;
    if(!moved&&Math.abs(dx)>6){moved=true;snap=el.style.scrollSnapType;el.style.scrollSnapType="none";el.style.scrollBehavior="auto";el.classList.add("dragging");try{el.setPointerCapture(id)}catch(x){}}
    if(moved){el.scrollLeft=s0-dx;e.preventDefault();}
  });
  function end(e){
    if(!down||(e&&e.pointerId!==id))return;down=false;
    if(!moved)return;
    var dx=e?e.clientX-x0:0;
    try{el.releasePointerCapture(id)}catch(x){}
    el.classList.remove("dragging");el.style.scrollBehavior="";
    if(onEnd)onEnd(dx,s0);
    requestAnimationFrame(function(){el.style.scrollSnapType=snap;});
    /* a drag isn't a click: stop the photo underneath from opening */
    el.addEventListener("click",function stop(c){c.stopPropagation();c.preventDefault();},{capture:true,once:true});
    setTimeout(function(){moved=false},0);
  }
  el.addEventListener("pointerup",end);el.addEventListener("pointercancel",end);
  el.addEventListener("dragstart",function(e){e.preventDefault()});
}

/* each person signs in their own ink, the same every year */
var INKS=["#F7ECD0","#F2C14E","#F59B5B","#F4A6C0","#E07BE0","#B79BF5","#7FB8F5","#6ED8F0","#4FD1B0","#8FD18B","#CDE36A","#B9C0C8"];
/* handed out in the order people joined, so nobody shares a colour until there are more people than inks */
function inkOf(uid){
  var pick=S.data.inks&&S.data.inks[uid];if(INKS.indexOf(pick)>-1)return pick;
  var u=S.data.users,ids=Object.keys(u).sort(function(a,b){return (u[a].since||0)-(u[b].since||0)||(a<b?-1:1)}),i=ids.indexOf(uid);
  if(i<0){var n=0,t=String(uid||"");for(var k=0;k<t.length;k++)n=(n*31+t.charCodeAt(k))>>>0;i=n;}
  return INKS[i%INKS.length];
}

/* hover (mouse) or a single tap shows who signed; tap and hold is still for editing your own */
var NAMETAG=null,NAMETIMER=0;
function hideName(){clearTimeout(NAMETIMER);if(NAMETAG){NAMETAG.remove();NAMETAG=null;}}
function showName(wall,el,uid,ms){
  hideName();
  var r=el.getBoundingClientRect(),w=wall.getBoundingClientRect();
  NAMETAG=h("span",{class:"sig-who","aria-hidden":"true",text:nameOf(uid),style:"--sig-ink:"+inkOf(uid)+";left:"+((r.left+r.width/2-w.left)/w.width*100)+"%;top:"+Math.max(0,r.top-w.top)+"px"});
  wall.appendChild(NAMETAG);
  if(ms)NAMETIMER=setTimeout(hideName,ms);
}
function nameOnTouch(wall,el,uid){
  var t0=0,x0=0,y0=0;
  el.addEventListener("pointerenter",function(e){if(e.pointerType==="mouse")showName(wall,el,uid,0);});
  el.addEventListener("pointerleave",function(e){if(e.pointerType==="mouse")hideName();});
  el.addEventListener("pointerdown",function(e){if(e.pointerType!=="mouse"){t0=Date.now();x0=e.clientX;y0=e.clientY;}});
  el.addEventListener("pointerup",function(e){
    if(e.pointerType==="mouse"||!t0)return;
    var quick=Date.now()-t0<400&&Math.abs(e.clientX-x0)<9&&Math.abs(e.clientY-y0)<9;t0=0;
    if(quick)showName(wall,el,uid,2500);
  });
}
window.addEventListener("scroll",function(){if(NAMETAG&&NAMETIMER)hideName();},{passive:true});

/* ================= walk log: set off, summit, back at the pub ================= */
var WTOPEN={};
var STEPS=[["start","Left the Llwyn"],["summit","At the summit"],["back","Back at the pub"]];
function hhmm(d){return ("0"+d.getHours()).slice(-2)+":"+("0"+d.getMinutes()).slice(-2);}
function mins(a,b){var x=a.split(":"),y=b.split(":");return (+y[0]*60+ +y[1])-(+x[0]*60+ +x[1]);}
function dur(m){if(m<0)m+=1440;return m<60?m+" min":Math.floor(m/60)+" h "+(m%60?(m%60)+" min":"").trim();}
function timesEl(y,isToday){
  var t=(S.data.times&&S.data.times[y])||{},any=STEPS.some(function(s){return t[s[0]]&&t[s[0]].t});
  var me=S.me,can=!!me,live=isToday;
  if(!any&&!(live&&can))return null;
  var msg=h("p",{class:"small muted",role:"status"});
  function save(k,val){saveData(function(d){if(!d.times[y]||typeof d.times[y]!=="object")d.times[y]={};
    if(val)d.times[y][k]={t:val,by:me.uid,at:Date.now()};else delete d.times[y][k];},"Walk time "+y,msg);}
  var next=live&&can?STEPS.filter(function(s){return !(t[s[0]]&&t[s[0]].t)})[0]:null;
  var rows=STEPS.map(function(s){
    var v=t[s[0]],row=h("li",{class:"wt-row"+(v&&v.t?" done":"")});
    function view(){
      row.replaceChildren(h("span",{class:"wt-l",text:s[1]}),h("b",{class:"wt-t",text:v&&v.t?v.t:"\u2014"}),
        v&&v.by&&S.data.users[v.by]?h("span",{class:"wt-by",text:nameOf(v.by)}):h("span",{class:"wt-by"}),
        can?h("button",{class:"link wt-edit",type:"button",text:v&&v.t?"Edit":"Add","aria-label":(v&&v.t?"Edit ":"Add ")+s[1]+" time",onclick:edit}):null);
    }
    function edit(){
      var inp=h("input",{type:"time",value:(v&&v.t)||hhmm(new Date()),"aria-label":s[1]+" time"});
      row.replaceChildren(h("span",{class:"wt-l",text:s[1]}),inp,
        h("button",{class:"btn solid",type:"button",text:"Save",onclick:function(){if(inp.value)save(s[0],inp.value)}}),
        v&&v.t?h("button",{class:"link",type:"button",text:"Clear",onclick:function(){save(s[0],null)}}):null,
        h("button",{class:"link",type:"button",text:"Cancel",onclick:view}));
      inp.focus();
    }
    view();return row;
  });
  var sum=[];
  if(t.start&&t.summit)sum.push("Up in "+dur(mins(t.start.t,t.summit.t)));
  if(t.summit&&t.back)sum.push("down in "+dur(mins(t.summit.t,t.back.t)));
  if(t.start&&t.back)sum.push("pub to pub "+dur(mins(t.start.t,t.back.t)));
  /* folds away: open on walk day, closed in past years */
  var key="wt-"+y,open=WTOPEN[key]!=null?WTOPEN[key]:!!live;
  var det=h("details",{class:"wtimes"},
    h("summary",{},h("span",{class:"wx-title",text:"Walk log"}),
      sum.length?h("span",{class:"wt-sum",text:sum[0].replace(/^./,function(c){return c.toUpperCase()})}):null),
    sum.length>1?h("p",{class:"wt-sum all",text:sum.join(" \u00b7 ").replace(/^./,function(c){return c.toUpperCase()})}):null,
    h("ul",{class:"wt-list"},rows),
    next?h("button",{class:"btn solid wt-now",type:"button",text:"Log \u201c"+next[1]+"\u201d now",onclick:function(){this.disabled=true;save(next[0],hhmm(new Date()));}}):null,
    msg);
  det.open=open;det.addEventListener("toggle",function(){WTOPEN[key]=det.open});
  return det;
}

/* ================= summit forecast ================= */
/* Open-Meteo: free, no key; asked for the summit itself (347 m), in mph and UK time */
var WX={lat:51.9996,lon:-4.824,elev:347,key:null,data:null,at:0,busy:false};
function wxIcon(code){
  var c=+code,p;
  var sun='<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>';
  var cloud='<path d="M7 18.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4A3.3 3.3 0 0 0 7 18.5z"/>';
  if(c===0)p=sun;
  else if(c<=2)p='<g transform="translate(-3 -3) scale(.8)">'+sun+'</g><path d="M9 20h9a3.4 3.4 0 0 0 .3-6.8 4.8 4.8 0 0 0-9.2 1.2A2.8 2.8 0 0 0 9 20z" fill="var(--night)"/>';
  else if(c===3)p=cloud;
  else if(c===45||c===48)p='<path d="M4 9h16M3 13h18M5 17h14"/>';
  else if((c>=51&&c<=67)||(c>=80&&c<=82))p='<path d="M7 14.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M8 17.5l-1 3M12 17.5l-1 3M16 17.5l-1 3"/>';
  else if((c>=71&&c<=77)||c===85||c===86)p='<path d="M7 14.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M8 18.5h.01M12 20h.01M16 18.5h.01M10 21.5h.01M14 21.5h.01" stroke-width="2.6"/>';
  else if(c>=95)p='<path d="M7 14.5h10.2a4 4 0 0 0 .4-8 5.6 5.6 0 0 0-10.8 1.4A3.3 3.3 0 0 0 7 14.5z"/><path d="M12.5 15.5l-2 3.5h3l-2 3.5"/>';
  else p=cloud;
  var w=document.createElement("span");w.setAttribute("aria-hidden","true");
  w.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>';
  return w.firstChild;
}
function wxWords(c){c=+c;
  if(c===0)return"Clear";if(c<=2)return"Some sun";if(c===3)return"Cloudy";if(c===45||c===48)return"Fog";
  if(c>=51&&c<=57)return"Drizzle";if(c>=61&&c<=67)return"Rain";if(c>=71&&c<=77)return"Snow";if(c>=80&&c<=82)return"Showers";
  if(c===85||c===86)return"Snow showers";if(c>=95)return"Thunder";return"Cloudy";}
/* one word for the walk's hours, worst first */
function wxSummary(H,idx){
  function any(f){return idx.some(f)}function max(k){return Math.max.apply(null,idx.map(function(i){return H[k][i]||0}))}
  var codes=idx.map(function(i){return +H.weather_code[i]}),gust=max("wind_gusts_10m"),rain=max("precipitation_probability"),
    feel=Math.min.apply(null,idx.map(function(i){return H.apparent_temperature[i]}));
  if(codes.some(function(c){return c>=95})||gust>=55)return"Stormy";
  if(codes.some(function(c){return (c>=71&&c<=77)||c===85||c===86}))return"Snowy";
  if(rain>=60||codes.filter(function(c){return (c>=51&&c<=67)||(c>=80&&c<=82)}).length>=2)return"Wet";
  if(gust>=35)return"Windy";
  if(codes.some(function(c){return c===45||c===48}))return"Foggy";
  if(feel<=0)return"Freezing";
  if(rain>=30)return"Showery";
  if(codes.every(function(c){return c<=1}))return"Clear";
  if(codes.some(function(c){return c<=2}))return"Bright spells";
  return"Cloudy";
}
function compass(d){return["N","NE","E","SE","S","SW","W","NW"][Math.round(((+d%360)+360)%360/45)%8];}
function wxWalk(){var t=yearList().filter(isWalkDay)[0];return t?walkOf(t):walk();}
async function loadWx(){
  var w=wxWalk();if(!w||!w.date)return null;
  var days=Math.round((parseDay(w.date)-today())/864e5);if(days<0||days>15)return {far:days};
  var key=w.date;
  if(WX.key===key&&WX.data&&Date.now()-WX.at<30*60e3)return WX.data;
  try{var c=JSON.parse(sessionStorage.getItem("carn-wx")||"null");if(c&&c.key===key&&Date.now()-c.at<30*60e3){WX.key=key;WX.data=c.data;WX.at=c.at;return c.data;}}catch(e){}
  var url="https://api.open-meteo.com/v1/forecast?latitude="+WX.lat+"&longitude="+WX.lon+"&elevation="+WX.elev+
    "&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m"+
    "&wind_speed_unit=mph&timezone=Europe%2FLondon&start_date="+w.date+"&end_date="+w.date;
  var r=await fetch(url);if(!r.ok)throw new Error("forecast "+r.status);
  var j=await r.json();WX.key=key;WX.data=j;WX.at=Date.now();
  try{sessionStorage.setItem("carn-wx",JSON.stringify({key:key,data:j,at:WX.at}))}catch(e){}
  return j;
}
function wxTip(t,feel,gust,rain){
  if(gust>=45)return"Gale on the top: hold onto your hat (and your pint).";
  if(rain>=60)return"Bring a proper waterproof.";
  if(feel<=0)return"Feels below freezing up there: gloves and a hat.";
  if(gust>=30)return"Blowy on the summit: an extra layer.";
  if(rain<20&&gust<20)return"Cracking day for it.";
  return"";
}
async function renderWx(){
  var box=$("#wx");if(!box||WX.busy)return;WX.busy=true;
  try{
    var j=await loadWx(),w=wxWalk();
    if(!j){box.hidden=true;return;}
    if(j.far!=null){box.hidden=true;return;}
    var H=j.hourly,start=+(String(w.time||"11:00").split(":")[0]);
    var idx=[0,1,2,3].map(function(k){return H.time.indexOf(w.date+"T"+("0"+(start+k)).slice(-2)+":00")}).filter(function(i){return i>-1});
    if(!idx.length){box.hidden=true;return;}
    var i0=idx[0],t=Math.round(H.temperature_2m[i0]),feel=Math.round(H.apparent_temperature[i0]),
      wind=Math.round(H.wind_speed_10m[i0]),gust=Math.round(Math.max.apply(null,idx.map(function(i){return H.wind_gusts_10m[i]}))),
      rain=Math.max.apply(null,idx.map(function(i){return H.precipitation_probability[i]||0})),code=H.weather_code[i0];
    var day=parseDay(w.date).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long"});
    box.replaceChildren(h("a",{class:"wx-link",href:"https://open-meteo.com/",target:"_blank",rel:"noopener","aria-label":"Weather on Carn Ingli for "+day+", from Open-Meteo"},
      h("h4",{class:"wx-title"},"Weather on Carn Ingli: ",h("span",{text:wxSummary(H,idx)})),
      h("p",{class:"wx-day",text:day+" \u00b7 on the summit"}),
      h("div",{class:"wx-hours"},idx.map(function(i){return h("div",{class:"wx-hr","aria-label":H.time[i].slice(11,16)+": "+wxWords(H.weather_code[i])+", "+Math.round(H.temperature_2m[i])+" degrees, gusts "+Math.round(H.wind_gusts_10m[i])+" mph"},h("span",{text:H.time[i].slice(11,16)}),wxIcon(H.weather_code[i]),h("b",{text:Math.round(H.temperature_2m[i])+"\u00b0"}),h("span",{text:Math.round(H.wind_gusts_10m[i])+" mph"}));}))));
    box.hidden=false;
  }catch(e){box.hidden=true;}
  finally{WX.busy=false;}
}

/* ================= challenges ================= */
/* issue and accept only; they close when the walk sets off, then read as a list for the pub */
function chalClose(y){var w=walkOf(y);return new Date(w.date+"T"+(w.time||"00:00")+":00").getTime();}
function chalOpen(y){return Date.now()<chalClose(y);}
function chalsOf(y){return (S.data.challenges||[]).filter(function(c){return c&&c.y===y}).sort(function(a,b){return (a.at||0)-(b.at||0)});}
function andList(a){return a.length<2?a.join(""):a.slice(0,-1).join(", ")+" and "+a[a.length-1];}
function pintsText(n){return n+" pint"+(n===1?"":"s");}
function walkers(){var u=S.data.users,ids=Object.keys(u).filter(function(k){return u[k]&&!u[k].removed});
  return ids.sort(function(a,b){return nameOf(a).localeCompare(nameOf(b))});}
function chalSentence(c){
  var t=String(c.text||"");
  return c.to?[h("b",{text:nameOf(c.by)})," challenged ",h("b",{text:nameOf(c.to)})," to "+t]
             :[h("b",{text:nameOf(c.by)})," set an open challenge: "+t];
}
function chalShow(y){return chalsOf(y).length||(chalOpen(y)&&(y===hostYear()||isWalkDay(y)));}
function chalSub(y){var w=walkOf(y);return chalOpen(y)?"Open until the walk sets off"+(w.time?" at "+w.time:"")+(w.set?"":" (date to be confirmed)"):"Closed · the list for the pub";}
/* on the page itself: one quiet line that opens the challenges */
function chalsEl(y){
  if(!chalShow(y))return null;
  var n=chalsOf(y).length,mine=chalsForMe(y).length;
  return h("button",{class:"chal-link",type:"button","aria-label":"Open challenges for "+y+" ("+n+")"+(mine?", "+mine+" for you":""),onclick:function(){openChals(y)}},
    h("span",{class:"chal-link-t"},h("b",{text:"Challenges"}),h("span",{class:"chal-n",text:String(n)})),
    mine?h("span",{class:"chal-you",text:mine+" for you"}):h("span",{class:"chal-link-s",text:chalOpen(y)?"Set one":"The list"}),
    h("span",{class:"chal-link-a","aria-hidden":"true",text:"\u2192"}));
}
/* open challenges you could take on that you haven't yet: named ones for you, and open ones */
function chalsForMe(y){var me=S.me;if(!me||!chalOpen(y))return [];
  return chalsOf(y).filter(function(c){var acc=c.acc||[];if(acc.indexOf(me.uid)>-1||c.by===me.uid)return false;return c.to?c.to===me.uid:true;});}
function chalYear(){var t=yearList().filter(isWalkDay)[0];return t||hostYear();}
/* 3. tell people when they arrive */
function chalSeen(){try{return JSON.parse(localStorage.getItem("carn-chal-seen")||"[]")}catch(e){return []}}
function chalMarkSeen(ids){try{var s=chalSeen();ids.forEach(function(i){if(s.indexOf(i)<0)s.push(i)});localStorage.setItem("carn-chal-seen",JSON.stringify(s.slice(-300)))}catch(e){}}
function chalNotice(){
  var old=$("#chal-note");if(old)old.remove();
  if(!S.me)return;
  var y=chalYear(),seen=chalSeen(),fresh=chalsForMe(y).filter(function(c){return seen.indexOf(c.id)<0});
  if(!fresh.length)return;
  var named=fresh.filter(function(c){return c.to}),txt;
  if(fresh.length===1){var c=fresh[0];txt=c.to?nameOf(c.by)+" has challenged you to "+c.text+" for "+pintsText(c.pints||1)+".":nameOf(c.by)+" set an open challenge: "+c.text+" for "+pintsText(c.pints||1)+".";}
  else txt="You've got "+fresh.length+" new challenges"+(named.length?", "+named.length+" just for you":"")+".";
  var ids=fresh.map(function(c){return c.id});
  var note=h("div",{id:"chal-note",role:"status"},
    h("p",{class:"note-h",text:fresh.length===1&&fresh[0].to?"You've been called out!":"Fresh challenges!"}),
    h("p",{},txt),
    h("div",{class:"row"},
      h("button",{class:"btn solid",type:"button",text:fresh.length===1?"See it":"See them",onclick:function(){chalMarkSeen(ids);note.remove();openChals(y);}}),
      h("button",{class:"btn quiet",type:"button",text:"Later",onclick:function(){chalMarkSeen(ids);note.remove();}})));
  document.body.appendChild(note);
}
function waIcon(){var w=document.createElement("span");w.className="wa";w.setAttribute("aria-hidden","true");
  w.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.5 2.5 0 0 0 1.7-1.2 2 2 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3z"/></svg>';return w;}
/* stakes drawn as pint glasses: full ones up to "filled", empty after */
function pintGlass(full){var w=document.createElement("span");w.className="pglass"+(full?" full":"");w.setAttribute("aria-hidden","true");
  w.innerHTML='<svg viewBox="0 0 20 26" width="16" height="21"><path d="M2.5 2h15l-2 21.5a1.5 1.5 0 0 1-1.5 1.4H6a1.5 1.5 0 0 1-1.5-1.4z" class="g"/><path d="M3.2 8.5h13.6l-1.5 15a1.4 1.4 0 0 1-1.4 1.2H6.1a1.4 1.4 0 0 1-1.4-1.2z" class="b"/><path d="M3.2 8.5c1.6-2.6 3.4-.6 5.2-2.2 1.6 1.4 3.4-.8 5.2.6 1.4-.9 2.5-.4 3.2 1.6z" class="f"/></svg>';return w;}
function pintGlasses(n,of){var s=document.createElement("span");s.className="pglasses";for(var i=1;i<=of;i++)s.appendChild(pintGlass(i<=n));return s;}
/* 4. share a challenge straight to WhatsApp */
function chalShareText(c){
  var t=c.to?nameOf(c.by)+" has challenged "+nameOf(c.to)+" to "+c.text:nameOf(c.by)+" has set an open challenge: "+c.text;
  return t+" for "+pintsText(c.pints||1)+". Take it on: "+location.origin+location.pathname+"#challenges";
}
/* after accepting: offer to tell the group */
function acceptShareText(c){
  return "I've accepted "+nameOf(c.by)+"'s challenge: "+c.text+", for "+pintsText(c.pints||1)+". Game on! "+location.origin+location.pathname+"#challenges";
}
function acceptedShare(c){
  modal("Accepted!",
    h("p",{class:"chal-t"},"You've accepted ",h("b",{text:nameOf(c.by)+"'s"})," challenge to "+c.text+" for "+pintsText(c.pints||1)+"."),
    h("div",{class:"row"},
      h("button",{class:"btn solid wa-btn",type:"button",onclick:function(){window.open("https://wa.me/?text="+encodeURIComponent(acceptShareText(c)),"_blank","noopener");dlg.close();}},waIcon(),h("span",{text:"Tell the group on WhatsApp"})),
      h("button",{class:"btn quiet",type:"button",text:"Not now",onclick:function(){dlg.close()}})));
}
function shareChal(c){window.open("https://wa.me/?text="+encodeURIComponent(chalShareText(c)),"_blank","noopener");}
var CH={y:null};
function openChals(y){CH.y=y;renderChals();var d=$("#chal-dlg");if(!d.open){d.showModal();try{history.pushState({chal:1},"")}catch(e){}}$("#chal-body").scrollTop=0;}
function renderChals(){
  var y=CH.y;if(y==null)return;
  $("#chal-h").textContent="Challenges "+y;$("#chal-sub").textContent=chalSub(y);
  $("#chal-body").replaceChildren(chalBody(y));
}
function chalBody(y){
  var list=chalsOf(y),open=chalOpen(y),me=S.me,msg=h("p",{class:"small muted",role:"status"});
  setTimeout(function(){CH.thump=null},900);
  var items=list.map(function(c){
    var acc=(c.acc||[]).filter(function(u){return S.data.users[u]}),mine=me&&acc.indexOf(me.uid)>-1;
    var canAccept=open&&me&&!mine&&(c.to?c.to===me.uid:c.by!==me.uid);
    var status;
    if(c.to)status=acc.length?"Accepted":open?"Waiting for "+nameOf(c.to):"Not accepted";
    else status=acc.length?"Accepted by "+andList(acc.map(nameOf)):open?"No takers yet":"No takers";
    var btn=canAccept?h("button",{class:"btn solid",type:"button",text:"Accept",onclick:function(){
      var b=this;b.disabled=true;b.textContent="Accepting…";CH.thump=c.id;
      saveData(function(d){if(!chalOpen(y))return false;var x=d.challenges.filter(function(k){return k.id===c.id})[0];
        if(!x)return false;x.acc=Array.isArray(x.acc)?x.acc:[];if(x.acc.indexOf(me.uid)>-1)return false;x.acc.push(me.uid);},
        "Accept a challenge",msg).then(function(){
          var x=chalsOf(y).filter(function(k){return k.id===c.id})[0];
          if(x&&(x.acc||[]).indexOf(me.uid)>-1)setTimeout(function(){acceptedShare(x)},650);});}}):null;
    /* whoever issued it can take it back before the walk sets off; no editing */
    var armed=false,del=open&&me&&c.by===me.uid?h("button",{class:"link chal-del",type:"button",text:"Delete",onclick:function(){
      if(!armed){armed=true;this.textContent="Delete for everyone?";return;}
      this.disabled=true;
      saveData(function(d){if(!chalOpen(y))return false;var n=d.challenges.length;d.challenges=d.challenges.filter(function(k){return !(k.id===c.id&&k.by===me.uid)});if(d.challenges.length===n)return false;},
        "Delete a challenge",msg);}}):null;
    var n=c.pints||1,stamp=acc.length?h("span",{class:"stamp"+(CH.thump===c.id?" thump":"")+(btn?" beside":""),"aria-hidden":"true"},"Accepted",acc.length>1?h("small",{text:"\u00d7"+acc.length}):null)
      :!open?h("span",{class:"stamp void","aria-hidden":"true",text:"Void"}):null;
    return h("li",{class:"chal slip"+(acc.length?" on":"")+(CH.thump===c.id&&acc.length?" thumped":"")},
      h("div",{class:"slip-top"},h("span",{class:"slip-no",text:"No. "+("00"+(list.indexOf(c)+1)).slice(-3)}),h("span",{class:"odds",text:"Odds "+n+"/1"})),
      h("p",{class:"chal-t"},chalSentence(c)),
      h("div",{class:"chal-foot"},h("span",{class:"glasses","aria-label":pintsText(n)},pintGlasses(n,n),h("span",{class:"glasses-n",text:pintsText(n)})),h("span",{class:"chal-s"+(acc.length?" yes":""),text:status})),
      stamp,
      h("div",{class:"chal-acts"},
        open?h("button",{class:"chal-share",type:"button","aria-label":"Share this challenge on WhatsApp",onclick:function(){shareChal(c)}},waIcon(),h("span",{text:"Share"})):null,
        del,btn));
  });
  return h("div",{class:"chals"},
    items.length?h("ol",{class:"chal-list"},items):h("p",{class:"muted",text:open?"No challenges yet. Set the first one.":"No challenges this year."}),
    open&&me?h("div",{class:"row"},h("button",{class:"btn solid",type:"button",text:"Issue a challenge",onclick:function(){openChallenge(y)}})):null,
    open&&!me?h("p",{class:"small muted",text:"Sign in to issue or accept a challenge."}):null,
    msg);
}
$("#chal-x").addEventListener("click",function(){$("#chal-dlg").close()});
$("#chal-dlg").addEventListener("close",function(){CH.y=null;try{if(history.state&&history.state.chal)history.back();}catch(e){}});
window.addEventListener("popstate",function(){if($("#chal-dlg").open)$("#chal-dlg").close();});
function openChallenge(y){
  var me=S.me;if(!me)return;
  var who=h("select",{id:"ch-who"},[h("option",{value:"",text:"Anyone (open challenge)"})].concat(
    walkers().filter(function(u){return u!==me.uid}).map(function(u){return h("option",{value:u,text:nameOf(u)})})));
  var what=field("Challenge","ch-what","text",{maxlength:"120",required:true,autocomplete:"off"});
  var pints=1,pick=h("div",{class:"pint-pick",role:"radiogroup","aria-label":"Pints"});
  function fill(){pick.querySelectorAll("button").forEach(function(b,i){b.setAttribute("aria-checked",String(i+1===pints));b.classList.toggle("on",i<pints);});}
  for(var n=1;n<=5;n++)(function(n){var b=h("button",{type:"button",role:"radio","aria-checked":String(n===1),"aria-label":pintsText(n),onclick:function(){pints=n;fill();preview();}},pintGlass(true),h("span",{class:"pn",text:String(n)}));pick.append(b);})(n);
  setTimeout(fill,0);
  var pv=h("p",{class:"chal-t chal-pv"}),note=h("p",{class:"small muted"}),go=h("button",{class:"btn solid",type:"submit",text:"Issue it"});
  function preview(){
    var ex=who.value?"do a shot of vodka halfway up":"first to neck a can at the summit";
    var t=what.inp.value.trim()||ex;what.inp.placeholder=ex;
    pv.replaceChildren.apply(pv,chalSentence({by:me.uid,to:who.value||null,text:t}).concat([" · "+pintsText(pints)]));
    note.textContent=who.value?"Only "+nameOf(who.value)+" can accept it.":"Anyone can accept it. Each person who does is taking you on.";
  }
  who.addEventListener("change",preview);what.inp.addEventListener("input",preview);preview();
  modal("Issue a challenge",
    h("form",{onsubmit:function(e){e.preventDefault();var t=what.inp.value.trim();if(!t)return;
      if(!chalOpen(y)){note.textContent="Challenges for "+y+" have closed.";return;}
      busy(go,true,"Issuing…");
      var c={id:code(8),y:y,by:me.uid,to:who.value||null,text:t.slice(0,120),pints:pints,at:Date.now(),acc:[]};
      saveData(function(d){d.challenges.push(c)},"Issue a challenge",note).then(function(){
        if(!chalsOf(y).some(function(k){return k.id===c.id}))return;
        modal("Challenge set",h("p",{class:"chal-t"},chalSentence(c).concat([" \u00b7 "+pintsText(c.pints)])),
          h("div",{class:"row"},h("button",{class:"btn solid wa-btn",type:"button",onclick:function(){shareChal(c)}},waIcon(),h("span",{text:"Share on WhatsApp"})),
            h("button",{class:"btn quiet",type:"button",text:"Done",onclick:function(){dlg.close()}})));});}},
      h("label",{},h("span",{class:"label",text:"Who"}),who),
      what.el,
      h("div",{},h("span",{class:"label",text:"Pints you'll buy if they do it"}),pick),
      h("div",{class:"chal-pvbox"},h("span",{class:"label",text:"It will read"}),pv),
      note,h("div",{class:"row"},go)));
}
/* re-draw when a walk sets off, so the buttons go */
(function(){var was=null;setInterval(function(){var k=chalOpen(hostYear())+":"+chalOpen(walk().year-1);if(was!==null&&k!==was)renderYears();was=k;},30000);})();

/* ================= forms in a dialog ================= */
var dlg=$("#dlg"),dlgIn=$("#dlg-in");
function modal(title){
  var kids=[].concat.apply([],[].slice.call(arguments,1)).filter(function(k){return k!=null&&k!==false});
  dlgIn.replaceChildren.apply(dlgIn,[h("div",{class:"dlg-head"},h("h2",{id:"dlg-h",text:title}),
    h("button",{class:"dlg-x",type:"button",id:"dlg-close","aria-label":"Close",text:"\u2715",onclick:function(){dlg.close()}}))].concat(kids));
  if(!dlg.open)dlg.showModal();
}
function field(label,id,type,attrs){
  var inp=h("input",Object.assign({type:type||"text",id:id},attrs||{}));
  return {el:h("label",{},h("span",{class:"label",text:label}),inp),inp:inp};
}
function busy(btn,on,text){btn.disabled=on;if(text)btn.textContent=text;}

function renderAcct(){
  var a=$("#acct");
  if(S.me){
    a.replaceChildren.apply(a,[!S.me.priv?h("button",{class:"link",type:"button",id:"finish-setup",text:"One-off update: confirm your password",onclick:openFinish}):null,
      S.asWalker&&realAdmin()?h("span",{class:"label",text:"Viewing as a Walker"}):null,
      h("button",{class:"btn",type:"button",id:"open-menu","aria-label":"Signed in as "+S.me.name+". Open menu",text:S.me.name,onclick:openMenu})].filter(Boolean));
  }else{
    a.replaceChildren(h("button",{class:"btn",type:"button",id:"open-signin",text:"Sign in",onclick:openSignIn}));
  }
}
function openFinish(){
  if(!S.me)return;
  var p=field("Your password","fs-pass","password",{autocomplete:"current-password",required:true}),
      msg=h("p",{class:"small err",role:"alert"}),go=h("button",{class:"btn solid wide",type:"submit",text:"Confirm"});
  modal("One-off update",h("p",{text:"Confirm your password to finish setting up your account. You only do this once, and you stay signed in."}),
    h("form",{onsubmit:async function(e){
      e.preventDefault();msg.textContent="";busy(go,true,"Checking\u2026");
      try{
        var me=S.me,box=await freshJson(CFG.data,"users/"+me.uid+".json"),sec;
        if(!box)throw new Error("Your account is waiting for a new link from an admin.");
        try{sec=await unseal(p.inp.value,box);}catch(x){throw new Error("That password isn't right.");}
        var priv=sec.priv,pub=box.pub;
        if(!priv||!pub){var pair=await newPair();priv=pair.priv;pub=pair.pub;await writeUserFile(me.uid,me.name,p.inp.value,me.token,priv,pub);}
        S.me.priv=priv;remember();dlg.close();renderAcct();
      }catch(x){say(msg,x);busy(go,false,"Confirm");}
    }},p.el,msg,go));
}
/* one button, everything else behind it */
function openMenu(){
  if(!S.me)return;
  var uid=S.me.uid;
  function item(id,text,fn,cls){return h("button",{class:"btn"+(cls?" "+cls:""),type:"button",id:id,text:text,onclick:fn});}
  modal(S.me.name,
    h("p",{class:"label",text:realAdmin()?"Admin":"Walker"}),
    h("div",{class:"menu"},
      isAdmin()?item("set-date","Walk dates",function(){dlg.close();openWalkForm();}):null,
      isAdmin()?item("open-admin","People and links",openAdmin):null,
      realAdmin()?item("as-walker",S.asWalker?"Back to Admin view":"View as a Walker",function(){S.asWalker=!S.asWalker;dlg.close();renderAll();}):null,
      S.data.sigs[uid]?item("redo-sig","Redo my signature",function(){
        openSign(function(sig){saveData(function(d){d.sigs[uid]=sig},"New signature",$("#status"))});}):null,
      item("sign-out","Sign out",function(){dlg.close();signOut();renderAll();},"quiet")));
}

/* ---- signatures ---- */
var SIG_W=300,SIG_H=120,SVGNS="http://www.w3.org/2000/svg";
function sigPath(sig){
  return (sig.strokes||[]).map(function(st){
    if(!Array.isArray(st)||st.length<2)return "";
    var d="M"+(+st[0])+" "+(+st[1]),i;
    if(st.length===2)return d+" l0.1 0";
    for(i=2;i+1<st.length;i+=2)d+=" L"+(+st[i])+" "+(+st[i+1]);
    return d;}).join(" ");
}
/* ---- the wall: one per year. Units: 100 = the wall's width, for x and y alike. ---- */
var SIG_UW=30,SIG_UH=12;
function prng(key){
  var hsh=2166136261,i;for(i=0;i<key.length;i++){hsh^=key.charCodeAt(i);hsh=Math.imul(hsh,16777619);}
  function next(){hsh^=hsh<<13;hsh^=hsh>>>17;hsh^=hsh<<5;return ((hsh>>>0)%100000)/100000;}
  next();return next;
}
/* room to look for a spot in: grows a row at a time, so a quiet wall stays short */
function wallHeight(n,maxY){return Math.max(20,Math.ceil(n/3)*15+6,(maxY||0)+9);}
function wallFit(taken){var m=0;taken.forEach(function(t){if(t.y>m)m=t.y});return Math.max(17,m+9);}
/* find the emptiest spot among the signatures already there */
function autoPlace(taken,Hu,key){
  var rnd=prng(key),best=null,bs=-Infinity,i,c,sc;
  for(i=0;i<220;i++){
    c={x:16+rnd()*68,y:8+rnd()*Math.max(1,Hu-15)};sc=9;
    taken.forEach(function(t){var dx=(c.x-t.x)/SIG_UW,dy=(c.y-t.y)/(SIG_UH*1.15),q=dx*dx+dy*dy;if(q<sc)sc=q;});
    sc-=c.y/Hu*0.12;
    if(sc>bs){bs=sc;best=c;}
  }
  return {x:Math.round(best.x*10)/10,y:Math.round(best.y*10)/10,r:Math.round((rnd()*2-1)*13),s:Math.round((0.82+rnd()*0.45)*100)/100};
}
function okPos(p){return p&&isFinite(p.x)&&isFinite(p.y)}
/* where everyone sits on a year's wall; anyone without a saved spot gets one worked out the same way every time */
function wallLayout(d,y,skip){
  var ids=[],k,pos={},taken=[],saved=(d.place&&d.place[y])||{},maxY=0;
  for(k in d.there)if(k!==skip&&Array.isArray(d.there[k])&&d.there[k].indexOf(y)>-1)ids.push(k);
  ids.sort();
  ids.forEach(function(u){if(okPos(saved[u])){pos[u]={x:+saved[u].x,y:+saved[u].y,r:+saved[u].r||0,s:+saved[u].s||1};taken.push(pos[u]);if(pos[u].y>maxY)maxY=pos[u].y;}});
  var Hu=wallHeight(ids.length,maxY);
  ids.forEach(function(u){if(!pos[u]){pos[u]=autoPlace(taken,Hu,u+":"+y);taken.push(pos[u]);}});
  return {ids:ids,pos:pos,taken:taken,Hu:wallFit(taken)};
}
function sigInk(uid){
  var sig=S.data.sigs[uid],name=nameOf(uid);
  if(!sig||!Array.isArray(sig.strokes)||!sig.strokes.length)return h("span",{class:"sig-name",text:name});
  var svg=document.createElementNS(SVGNS,"svg"),p=document.createElementNS(SVGNS,"path"),t=document.createElementNS(SVGNS,"title");
  svg.setAttribute("viewBox","0 0 "+SIG_W+" "+SIG_H);svg.setAttribute("class","sig");svg.setAttribute("role","img");svg.setAttribute("aria-label",name+"'s signature");
  t.textContent=name;p.setAttribute("d",sigPath(sig));svg.append(t,p);return svg;
}
function setPos(el,p,Hu){
  el.style.left=p.x+"%";el.style.top=(p.y/Hu*100)+"%";
  el.style.transform="translate(-50%,-50%) rotate("+p.r+"deg) scale("+p.s+")";
}
var M=null; /* the signature being moved: {y,pos,Hu,live} */
function wallEl(y){
  var L=wallLayout(S.data,y),moving=M&&M.y===y&&S.me,Hu=moving?M.Hu:L.Hu;
  var wall=h("div",{class:"wall"+(moving?" placing":""),role:"list","aria-label":"Signed by",style:CAN_RATIO?"aspect-ratio:100/"+Hu:"height:0;padding-bottom:"+Hu+"%"});
  L.ids.forEach(function(u){
    var mine=moving&&u===S.me.uid,p=mine?M.pos:L.pos[u],el=h("span",{class:"wsig"+(mine?" mine":""),role:"listitem",style:"--sig-ink:"+(mine&&M.ink?M.ink:inkOf(u))},sigInk(u));
    setPos(el,p,Hu);
    if(!mine)nameOnTouch(wall,el,u);
    if(mine){
      M.el=el;
      var drag=null;
      el.addEventListener("pointerdown",function(e){e.preventDefault();try{el.setPointerCapture(e.pointerId)}catch(z){}
        var r=wall.getBoundingClientRect();drag={ox:e.clientX-(r.left+M.pos.x/100*r.width),oy:e.clientY-(r.top+M.pos.y/100*r.width)};});
      el.addEventListener("pointermove",function(e){if(!drag)return;e.preventDefault();var r=wall.getBoundingClientRect();
        M.pos.x=Math.round(Math.max(6,Math.min(94,(e.clientX-drag.ox-r.left)/r.width*100))*10)/10;
        M.pos.y=Math.round(Math.max(5,Math.min(Hu-5,(e.clientY-drag.oy-r.top)/r.width*100))*10)/10;
        setPos(el,M.pos,Hu);});
      el.addEventListener("pointerup",function(){drag=null});el.addEventListener("pointercancel",function(){drag=null});
    }
    else if(S.me&&u===S.me.uid&&!M){
      el.classList.add("own");el.setAttribute("tabindex","0");el.setAttribute("aria-label","Your signature. Press and hold, or press Enter, to move it.");
      var timer=null,sx=0,sy=0;
      function cancel(){clearTimeout(timer);timer=null;}
      el.addEventListener("pointerdown",function(e){sx=e.clientX;sy=e.clientY;cancel();
        timer=setTimeout(function(){timer=null;try{navigator.vibrate&&navigator.vibrate(12)}catch(z){}startMove(y);},480);});
      el.addEventListener("pointermove",function(e){if(timer&&(Math.abs(e.clientX-sx)>9||Math.abs(e.clientY-sy)>9))cancel();});
      el.addEventListener("pointerup",cancel);el.addEventListener("pointercancel",cancel);el.addEventListener("pointerleave",cancel);
      el.addEventListener("contextmenu",function(e){e.preventDefault()});
      el.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();startMove(y);}});
    }
    wall.append(el);
  });
  return wall;
}
function moveControls(y,msg){
  var size=h("input",{type:"range",id:"mv-size",min:"0.6",max:"1.9",step:"0.05","aria-label":"Size"}),
      tilt=h("input",{type:"range",id:"mv-tilt",min:"-35",max:"35",step:"1","aria-label":"Tilt"});
  size.value=M.pos.s;tilt.value=M.pos.r;
  size.addEventListener("input",function(){M.pos.s=+size.value;setPos(M.el,M.pos,M.Hu)});
  tilt.addEventListener("input",function(){M.pos.r=+tilt.value;setPos(M.el,M.pos,M.Hu)});
  var me=S.me.uid;if(!M.ink)M.ink=inkOf(me);
  var taken={};Object.keys(S.data.users).forEach(function(u){if(u!==me&&!S.data.users[u].removed)taken[inkOf(u)]=(taken[inkOf(u)]||[]).concat(nameOf(u));});
  var sw=h("div",{class:"inks",role:"radiogroup","aria-label":"Ink colour"},INKS.map(function(c){
    return h("button",{type:"button",role:"radio","aria-checked":String(c===M.ink),class:"ink"+(taken[c]?" taken":""),style:"--c:"+c,
      "aria-label":"Ink "+(INKS.indexOf(c)+1)+(taken[c]?", also used by "+andList(taken[c]):""),title:taken[c]?"Also used by "+andList(taken[c]):"",
      onclick:function(){M.ink=c;sw.querySelectorAll("button").forEach(function(b){b.setAttribute("aria-checked",String(b===this))},this);if(M.el)M.el.style.setProperty("--sig-ink",c);}});}));
  return h("div",{class:"mover"},
    h("p",{class:"small",text:"Drag your signature where you want it."}),
    h("label",{class:"slide"},h("span",{class:"label",text:"Size"}),size),
    h("label",{class:"slide"},h("span",{class:"label",text:"Tilt"}),tilt),
    h("div",{class:"slide"},h("span",{class:"label",text:"Ink"}),sw),
    h("p",{class:"small muted",text:"A dot means someone else uses that ink too. Your ink is the same on every year."}),
    h("div",{class:"row"},
      h("button",{class:"btn solid",type:"button",id:"mv-stick",text:"Stick it",onclick:function(){
        var uid=S.me.uid,p={x:M.pos.x,y:M.pos.y,r:M.pos.r,s:M.pos.s};
        var ink=M.ink,inkChanged=ink!==inkOf(uid);M=null;
        saveData(function(d){if(!d.place[y]||typeof d.place[y]!=="object")d.place[y]={};d.place[y][uid]=p;if(inkChanged)d.inks[uid]=ink;},"Place signature on "+y,msg);}}),
      h("button",{class:"btn quiet",type:"button",text:"Cancel",onclick:function(){M=null;renderYears()}}),
      h("button",{class:"link",type:"button",text:"Redraw signature",onclick:function(){
        openSign(function(sig){saveData(function(d){d.sigs[me]=sig},"New signature",msg)});}})));
}
function startMove(y){
  var L=wallLayout(S.data,y),p=L.pos[S.me.uid];if(!p)return;
  S.hintYear=null;
  M={y:y,pos:{x:p.x,y:p.y,r:p.r,s:p.s},Hu:L.Hu+14,live:false};
  renderYears();M.live=true;
}
function openSign(done){
  var cv=h("canvas",{id:"sig-pad",class:"sigpad","aria-label":"Draw your signature here"}),strokes=[],cur=null,n=0,
      msg=h("p",{class:"small err",role:"alert"}),
      save=h("button",{class:"btn solid",type:"button",id:"sig-save",text:"Save signature"}),
      clear=h("button",{class:"btn quiet",type:"button",text:"Clear"});
  modal("Sign the summit",h("p",{text:"Sign once with your finger. The same signature goes on every year you were there."}),cv,msg,h("div",{class:"row"},save,clear));
  var r=cv.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2),x=cv.getContext("2d");
  cv.width=r.width*dpr;cv.height=r.height*dpr;x.scale(dpr,dpr);x.lineCap="round";x.lineJoin="round";x.lineWidth=2.6;
  x.strokeStyle=(S.me&&inkOf(S.me.uid))||getComputedStyle(document.documentElement).getPropertyValue("--bone").trim()||"#fff";
  function pt(e){var b=cv.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top,b.width,b.height];}
  function norm(p){return [Math.round(Math.max(0,Math.min(SIG_W,p[0]*SIG_W/p[2]))*10)/10,Math.round(Math.max(0,Math.min(SIG_H,p[1]*SIG_H/p[3]))*10)/10];}
  cv.addEventListener("pointerdown",function(e){e.preventDefault();try{cv.setPointerCapture(e.pointerId)}catch(z){}
    var p=pt(e),q=norm(p);cur={last:p,pts:[q[0],q[1]]};strokes.push(cur.pts);n++;x.beginPath();x.moveTo(p[0],p[1]);x.lineTo(p[0]+0.1,p[1]);x.stroke();});
  cv.addEventListener("pointermove",function(e){if(!cur)return;e.preventDefault();var p=pt(e),dx=p[0]-cur.last[0],dy=p[1]-cur.last[1];
    if(dx*dx+dy*dy<6||n>1500)return;var q=norm(p);x.beginPath();x.moveTo(cur.last[0],cur.last[1]);x.lineTo(p[0],p[1]);x.stroke();cur.last=p;cur.pts.push(q[0],q[1]);n++;});
  function up(){cur=null}
  cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);
  clear.addEventListener("click",function(){strokes=[];n=0;cur=null;x.clearRect(0,0,r.width,r.height);msg.textContent="";});
  save.addEventListener("click",function(){
    if(n<6){msg.textContent="Draw your signature in the box first.";return;}
    dlg.close();done({v:1,strokes:strokes});});
}

/* ---- sign in ---- */
function findUser(name){
  var want=name.trim().toLowerCase(),k,u;
  for(k in S.data.users){u=S.data.users[k];if(u&&!u.removed&&String(u.name).trim().toLowerCase()===want)return k;}
  return null;
}
function openSignIn(){
  var n=field("Your name","si-name","text",{autocomplete:"username",required:true}),
      p=field("Password","si-pass","password",{autocomplete:"current-password",required:true}),
      msg=h("p",{class:"small err",role:"alert"}),go=h("button",{class:"btn solid wide",type:"submit",text:"Sign in"}),
      ask=h("div",{class:"callout"},
        h("div",{},h("p",{class:"callout-h",text:"No account?"}),h("p",{class:"small muted",text:"Ask for a personal link."})),
        h("button",{class:"btn quiet",type:"button",id:"open-request",text:"Ask to join",onclick:openRequest})),
      note=h("p",{class:"small muted",text:"No account? You need a one-time link from an admin."});
  modal("Sign in",h("form",{onsubmit:async function(e){
    e.preventDefault();msg.textContent="";busy(go,true,"Checking\u2026");
    try{
      var latest=await freshJson(CFG.data,"data.json");if(latest)S.data=tidyData(latest);
      var uid=findUser(n.inp.value);
      if(!uid)throw new Error("There's no account called \""+n.inp.value.trim()+"\". Check the spelling, or ask an admin for a link.");
      var box=await freshJson(CFG.data,"users/"+uid+".json");
      if(!box)throw new Error("That account is waiting for a new link from an admin.");
      var sec;try{sec=await unseal(p.inp.value,box);}catch(x){throw new Error("That password isn't right.");}
      var token=sec.token,priv=sec.priv,pub=box.pub,name=S.data.users[uid].name,letter=await readLetter(uid,priv),keyAt=0,reseal=false;
      if(letter&&letter.token!==token&&await keyWorks(letter.token)){token=letter.token;keyAt=letter.at;reseal=true;}
      else if(!(await keyWorks(token)))throw new Error("Your sign-in key has expired or been cancelled. Ask an admin for a new link.");
      /* older accounts: fit the letterbox now that we have the password */
      if(!priv||!pub){var pair=await newPair();priv=pair.priv;pub=pair.pub;reseal=true;}
      /* the letter stays in the box so this person's other devices can still collect it */
      if(reseal){try{await writeUserFile(uid,name,p.inp.value,token,priv,pub);}catch(z){}}
      S.me={uid:uid,name:name,level:S.data.users[uid].level==="admin"?"admin":"walker",token:token,priv:priv,keyAt:keyAt};
      S.notice="";remember();dlg.close();await load();noteSeen();
    }catch(x){say(msg,x);busy(go,false,"Sign in");}
  }},n.el,p.el,msg,go),ask,note);
  /* the plain copy of the settings can lag a few minutes; fetch the newest so the button shows as soon as it is switched on */
  function showAsk(){var on=!!S.admin.requestUrl;ask.hidden=!on;note.hidden=on;}
  showAsk();
  freshJson(CFG.site,"admin.json").then(function(a){if(a){S.admin=tidyAdmin(a);showAsk();}}).catch(function(){});
}

/* ---- make an account from a key ---- */
async function makeAccount(token,level,name,password,adoptUid){
  var uid=adoptUid||hex(rand(5)),pair=await newPair();
  await writeUserFile(uid,name,password,token,pair.priv,pair.pub);
  if(adoptUid)await dropLetter(uid,token);
  S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){tidyData(d);
    d.users[uid]={name:name,level:level,since:(d.users[uid]&&d.users[uid].since)||Date.now()};},"Add "+name,token));
  S.me={uid:uid,name:name,level:level,token:token,priv:pair.priv};S.notice="";remember();
}
function accountFields(prefix){
  var n=field("Your name, as the others know you",prefix+"-name","text",{autocomplete:"username",required:true,maxlength:"30"}),
      p=field("Choose a password (10 characters or more)",prefix+"-pass","password",{autocomplete:"new-password",required:true,minlength:"10"}),
      p2=field("Password again",prefix+"-pass2","password",{autocomplete:"new-password",required:true});
  function check(){
    var name=n.inp.value.trim();
    if(name.length<2)throw new Error("Enter your name.");
    if(p.inp.value.length<10)throw new Error("Use a password of 10 characters or more.");
    if(p.inp.value!==p2.inp.value)throw new Error("The two passwords don't match.");
    return {name:name,password:p.inp.value};
  }
  return {els:[n.el,p.el,p2.el],check:check};
}

/* ---- one-time link ---- */
var LINKS_BLANK={v:1,links:[]};
function shortDay(t){var d=new Date(t);return d.getDate()+" "+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]+(d.getFullYear()!==new Date().getFullYear()?" "+d.getFullYear():"");}
function tidyLinks(d){if(!d||typeof d!=="object")d={};if(!Array.isArray(d.links))d.links=[];d.links=d.links.filter(function(l){return l&&typeof l==="object"});return d;}
function firstAdmin(){var u=S.data.users,ids=Object.keys(u).filter(function(k){return u[k].level==="admin"});
  ids.sort(function(a,b){return (u[a].since||0)-(u[b].since||0)});return ids[0];}
async function openJoin(c){
  modal("Joining the walk",h("p",{class:"muted",text:"Checking your link…"}));
  var id=await inviteId(c),box=null,sec=null;
  /* a brand-new link can take a minute to appear on GitHub's plain file address, so ask the API first and retry before giving up */
  for(var tries=0;tries<5&&!box;tries++){
    if(tries)await pause(1500);
    try{var j=await api("GET",repoPath(CFG.data)+"/contents/invite.json?ref=invite-"+id+"&t="+Date.now(),null,null);box=JSON.parse(td.decode(unb64(j.content)));}
    catch(e){try{box=await rawJson(CFG.data,"invite.json","invite-"+id);}catch(x){box=null;}}
  }
  try{if(box)sec=await unseal(c,box);}catch(e){sec=null;}
  if(sec&&sec.token&&linkExpiry(box)&&Date.now()>linkExpiry(box)){
    modal("This link has expired",h("p",{text:"Links last "+LINK_DAYS+" days, and this one ran out on "+niceDay(linkExpiry(box))+"."}),
      h("p",{class:"muted",text:"Ask an admin for a new one."}));
    return;
  }
  if(!sec||!sec.token){
    modal("This link isn't working",h("p",{text:"Either it's already been used (each link works once), or it's brand new and GitHub hasn't caught up yet."}),
      h("p",{class:"muted",text:"Wait a minute and open the link again. If you've already set your name and password, use Sign in. Otherwise message whoever sent you the link. There's no need to ask to join."}),
      h("div",{class:"row"},h("button",{class:"btn",type:"button",text:"Try the link again",onclick:function(){openJoin(c)}})),
      h("div",{class:"row"},h("button",{class:"btn solid",type:"button",text:"Sign in",onclick:openSignIn})));
    return;
  }
  var forName=box.for?String(box.for).slice(0,30):"";
  /* opened on a device that's already signed in: almost always the admin checking a link meant for someone else */
  if(S.me&&!openJoin.anyway){
    modal("This link is for "+(forName||"someone else"),
      h("p",{text:"You're signed in as "+S.me.name+" on this device. Send the link to "+(forName||"them")+" rather than using it here. It works once."}),
      h("div",{class:"row"},h("button",{class:"btn quiet",type:"button",text:"Use it here anyway",onclick:function(){signOut();openJoin.anyway=true;openJoin(c);}})));
    return;
  }
  openJoin.anyway=false;
  var f=accountFields("jn"),msg=h("p",{class:"small err",role:"alert"}),go=h("button",{class:"btn solid",type:"submit",text:"Join"});
  var nameInp=f.els[0].querySelector("input");
  /* keep the browser from filling in a saved sign-in over the name this link was made for */
  nameInp.setAttribute("autocomplete","off");nameInp.setAttribute("name","jn-"+code(4));nameInp.setAttribute("data-lpignore","true");
  if(forName){nameInp.value=forName;var typed=false;nameInp.addEventListener("keydown",function(){typed=true});
    [150,600,1500].forEach(function(t){setTimeout(function(){if(!typed&&nameInp.value!==forName)nameInp.value=forName;},t)});}
  modal(forName?"Welcome, "+forName:"Joining the walk",h("p",{text:"Set your name and a password. After this the link stops working, and you sign in with these on any phone or computer."}),
    h("form",{onsubmit:async function(e){
      e.preventDefault();msg.textContent="";
      try{
        var v=f.check();busy(go,true,"Setting you up…");
        S.data=tidyData((await getFile(CFG.data,"data.json",sec.token)).data);
        var clash=findUser(v.name),adopt=null;
        if(clash){
          var u=S.data.users[clash];
          if(u.reset)adopt=clash;
          else{
            /* same person renewing their key: their old password proves it */
            var oldBox=await freshJson(CFG.data,"users/"+clash+".json");
            try{if(oldBox)await unseal(v.password,oldBox);adopt=clash;}catch(x){throw new Error("Someone is already using that name. Pick another, or use your existing password to renew.");}
          }
        }
        await makeAccount(sec.token,sec.level==="admin"?"admin":"walker",v.name,v.password,adopt);
        try{await api("DELETE",repoPath(CFG.data)+"/git/refs/heads/invite-"+id,null,sec.token);}catch(x){}
        try{var who=S.me&&S.me.uid;await update(CFG.data,"links.json",LINKS_BLANK,function(d){tidyLinks(d);
          var x=d.links.filter(function(l){return l.id===id})[0];if(!x){x={id:id,for:box.for||"",level:sec.level||"walker",made:box.made||0};d.links.push(x);}
          x.status="used";x.uid=who;x.used=Date.now();},"Link used",sec.token);}catch(x){}
        history.replaceState(null,"",location.pathname);
        dlg.close();await load();noteSeen();
      }catch(x){say(msg,x);busy(go,false,"Join");}
    }},f.els,msg,h("div",{class:"row"},go)));
}

/* ---- first admin ---- */
function openSetup(){
  /* setup happens once; drop #setup from the address so a refresh doesn't bring it back */
  try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}
  var hasAdmin=Object.keys(S.data.users).some(function(k){return S.data.users[k].level==="admin"&&!S.data.users[k].removed});
  if(hasAdmin)return;
  var k=field("Your admin key from GitHub","su-key","password",{autocomplete:"off",required:true}),f=accountFields("su"),
      msg=h("p",{class:"small err",role:"alert"}),go=h("button",{class:"btn solid",type:"submit",text:"Set up"});
  modal("First-time setup",h("p",{text:"This makes you the first admin. Paste the key you created for yourself, then set your name and password."}),
    h("form",{onsubmit:async function(e){
      e.preventDefault();msg.textContent="";
      try{var v=f.check(),tok=k.inp.value.trim();busy(go,true,"Setting up…");
        await makeAccount(tok,"admin",v.name,v.password,null);
        await update(CFG.site,"admin.json",BLANK_ADMIN,function(a){tidyAdmin(a)},"Set up admin file",tok);
        history.replaceState(null,"",location.pathname);dlg.close();await load();
      }catch(x){if(x.status===401)x=new Error("GitHub didn't accept that key. Check you copied all of it.");
        else if(x.status===403||x.status===404)x=new Error("That key can't write to both repos. An admin key needs Contents: Read and write on carn-ingli and carn-ingli-data.");
        say(msg,x);busy(go,false,"Set up");}
    }},k.el,f.els,msg,h("div",{class:"row"},go)));
}

/* ---- ask to join ---- */
function openRequest(){
  var n=field("Your name","rq-name","text",{required:true,maxlength:"60"}),
      c=field("Your email","rq-contact","email",{required:true,maxlength:"120",autocomplete:"email",inputmode:"email"}),
      cnote=h("p",{class:"small muted",style:"margin-top:-6px",text:"This is how Pete will contact you if there are any issues."}),
      t=field("Anything to add","rq-note","text",{maxlength:"300"}),
      hp=h("input",{type:"text",id:"rq-website",class:"hp",tabindex:"-1",autocomplete:"off","aria-hidden":"true"}),
      msg=h("p",{class:"small",role:"status"}),go=h("button",{class:"btn solid",type:"submit",text:"Send request"});
  modal("Ask to join",h("p",{text:"Send your name and email. If you're one of us, you'll get a personal link."}),
    h("form",{onsubmit:async function(e){
      e.preventDefault();busy(go,true,"Sending…");
      try{await fetch(S.admin.requestUrl,{method:"POST",mode:"no-cors",headers:{"Content-Type":"text/plain;charset=utf-8"},
          body:JSON.stringify({name:n.inp.value.trim(),contact:c.inp.value.trim(),note:t.inp.value.trim(),website:hp.value})});
        modal("Request sent",h("p",{text:"Thanks. Your details have gone to the admin, not onto this site."}));
      }catch(x){msg.textContent="That didn't send. Check your signal and try again.";busy(go,false,"Send request");}
    }},n.el,c.el,cnote,t.el,hp,msg,h("div",{class:"row"},go)));
}

/* ---- admin panel ---- */
var KEY_URL="https://github.com/settings/personal-access-tokens/new",KEYS_URL="https://github.com/settings/personal-access-tokens";
/* GitHub's new-key form, filled in as far as GitHub allows */
function keyUrl(name,level){
  return KEY_URL+"?name="+encodeURIComponent(("Chepmas "+(name||"walker")).slice(0,40))+
    "&description="+encodeURIComponent("Chepmas Walk site. "+(level==="admin"?"Admin":"Walker")+" key for "+(name||"a walker")+".")+
    "&target_name="+encodeURIComponent(CFG.owner)+"&expires_in=none&contents=write";
}
function keySteps(level){
  return h("ol",{class:"small"},
    h("li",{text:"On GitHub, set Repository access to \"Only select repositories\" and pick "+(level==="admin"?CFG.data+" and "+CFG.site:CFG.data)+"."}),
    h("li",{text:"Check Expiration says \"No expiration\" and Contents says \"Read and write\"."}),
    h("li",{text:"Generate the key, copy it, and paste it below."}));
}
async function openAdmin(){
  if(!isAdmin())return;
  var tok=S.me.token,site=location.origin+location.pathname;
  /* invite */
  var lab=field("Their name","ad-for","text",{maxlength:"30",required:true}),
      key=field("Paste their new key","ad-key","password",{autocomplete:"off",required:true}),
      lvl=h("select",{id:"ad-level","aria-label":"Level"},h("option",{value:"walker",text:"Walker: can post"}),h("option",{value:"admin",text:"Admin: can also set the date and manage people"})),
      steps=h("div",{},keySteps("walker")),
      mkKey=h("button",{class:"btn",type:"button",id:"ad-mkkey",text:"Make their key on GitHub",onclick:function(){window.open(keyUrl(lab.inp.value.trim(),lvl.value),"_blank","noopener");}}),
      out=h("div",{}),imsg=h("p",{class:"small err",role:"alert"}),mk=h("button",{class:"btn solid",type:"submit",text:"Make one-time link"});
  var inviteForm=h("form",{onsubmit:async function(e){
    e.preventDefault();imsg.textContent="";busy(mk,true,"Making link…");
    try{
      var c=code(16),id=await inviteId(c),box=await seal(c,{token:key.inp.value.trim(),level:lvl.value},CODE_ITER);
      box.for=lab.inp.value.trim();box.made=Date.now();
      var blob=await api("POST",repoPath(CFG.data)+"/git/blobs",{content:JSON.stringify(box),encoding:"utf-8"},tok);
      var tree=await api("POST",repoPath(CFG.data)+"/git/trees",{tree:[{path:"invite.json",mode:"100644",type:"blob",sha:blob.sha}]},tok);
      var commit=await api("POST",repoPath(CFG.data)+"/git/commits",{message:"One-time link",tree:tree.sha,parents:[]},tok);
      await api("POST",repoPath(CFG.data)+"/git/refs",{ref:"refs/heads/invite-"+id,sha:commit.sha},tok);
      try{await update(CFG.data,"links.json",LINKS_BLANK,function(d){tidyLinks(d);d.links.push({id:id,for:box.for,level:lvl.value,made:box.made,by:S.me.uid,status:"waiting"});},"Log a link",tok);}catch(x){}
      var link=site+"#join="+c,who=box.for||"there",
          text="Hi "+who+", this is your personal link to join the Chepmas Walk site, where we keep the photos and plans for the walk up Carn Ingli.\n\n"+
               "Open it, then set your name and a password. It works once and expires on "+niceDay(linkExpiry(box))+".\n\n"+link;
      function copier(btn,label,value){return function(){navigator.clipboard.writeText(value).then(function(){btn.textContent="Copied"},function(){btn.textContent="Press and hold the text to copy"});
        setTimeout(function(){btn.textContent=label},2500);};}
      var cp=h("button",{class:"btn solid",type:"button",id:"ad-copy",text:"Copy message"}),cl=h("button",{class:"btn quiet",type:"button",text:"Copy link only"});
      cp.addEventListener("click",copier(cp,"Copy message",text));cl.addEventListener("click",copier(cl,"Copy link only",link));
      out.replaceChildren(h("p",{text:"Send this to "+who+" privately."}),h("p",{class:"linkbox",id:"ad-msg","data-link":link,style:"white-space:pre-wrap",text:text}),h("div",{class:"row"},cp,cl));
      key.inp.value="";lab.inp.value="";busy(mk,false,"Make one-time link");listPending();
    }catch(x){say(imsg,x);busy(mk,false,"Make one-time link");}
  }},lab.el,h("label",{},h("span",{class:"label",text:"Level"}),lvl),h("div",{class:"row"},mkKey),steps,key.el,imsg,h("div",{class:"row"},mk));
  lvl.addEventListener("change",function(){steps.replaceChildren(keySteps(lvl.value))});
  /* pending links */
  var pend=h("ul",{class:"people links",id:"ad-pending"});
  /* every link made, with what became of it */
  async function listPending(){
    try{
      var res=await Promise.all([api("GET",repoPath(CFG.data)+"/branches?per_page=100",null,tok),
        getFile(CFG.data,"links.json",tok).then(function(f){return tidyLinks(f.data||JSON.parse(JSON.stringify(LINKS_BLANK)))}).catch(function(){return tidyLinks({})})]);
      var live={},rows=[],logged={},users=S.data.users;
      res[0].forEach(function(b){var m=/^invite-([0-9a-f]{24})$/.exec(b.name);if(m)live[m[1]]=b.name;});
      res[1].links.forEach(function(l){logged[l.id]=1;if(l.uid)logged["u:"+l.uid]=1;rows.push(l);});
      /* links made before the log existed */
      await Promise.all(Object.keys(live).filter(function(id){return !logged[id]}).map(async function(id){
        var box=await rawJson(CFG.data,"invite.json",live[id]).catch(function(){return null});
        rows.push({id:id,for:(box&&box.for)||"",made:(box&&box.made)||0,status:"waiting"});}));
      Object.keys(users).forEach(function(uid){var u=users[uid];
        if(logged["u:"+uid])return;
        if(u.since&&!(u.level==="admin"&&uid===firstAdmin()))rows.push({for:u.name,level:u.level,made:u.since,status:"used",uid:uid,used:u.since,old:true});});
      rows.sort(function(a,b){return (b.used||b.made||0)-(a.used||a.made||0)});
      if(!rows.length){pend.replaceChildren(h("li",{class:"muted small",text:"No links made yet."}));return;}
      pend.replaceChildren.apply(pend,rows.map(function(l){
        var st=l.status,ex=l.made?l.made+LINK_DAYS*864e5:0,cls,txt,btn=null;
        if(st==="waiting"&&!live[l.id])st="gone";
        if(st==="waiting"&&ex&&Date.now()>ex)st="expired";
        if(st==="used"){cls="ok";txt=l.uid&&users[l.uid]?"Joined as "+users[l.uid].name+(users[l.uid].removed?" (cut off)":""):"Used";if(l.used)txt+=" · "+shortDay(l.used);}
        else if(st==="waiting"){cls="wait";txt="Waiting · expires "+shortDay(ex);}
        else if(st==="expired"){cls="";txt="Expired · "+shortDay(ex);}
        else if(st==="cancelled"){cls="";txt="Cancelled";}
        else{cls="";txt="No longer valid";}
        if((st==="waiting"||st==="expired")&&live[l.id])btn=h("button",{class:"btn quiet",type:"button",text:st==="expired"?"Remove":"Cancel link",onclick:async function(){this.disabled=true;
          try{await api("DELETE",repoPath(CFG.data)+"/git/refs/heads/"+live[l.id],null,tok);}catch(x){}
          try{await update(CFG.data,"links.json",LINKS_BLANK,function(d){tidyLinks(d);var x=d.links.filter(function(k){return k.id===l.id})[0];
            if(!x){x={id:l.id,for:l.for,made:l.made};d.links.push(x);}x.status="cancelled";x.cancelled=Date.now();},"Cancel a link",tok);}catch(x){}
          listPending();}});
        return h("li",{},h("span",{class:"lk"},h("span",{},h("b",{text:l.for||"Unnamed link"}),
            h("span",{class:"muted",text:" · "+(l.level==="admin"?"Admin":"Walker")+(l.made&&!l.old?" · made "+shortDay(l.made):"")})),
            h("span",{class:"lk-s "+cls,text:txt})),btn);
      }));
    }catch(x){pend.replaceChildren(h("li",{class:"small err",text:"Couldn't list the links."}));}
  }
  /* people */
  var people=h("ul",{class:"people",id:"ad-people"}),pmsg=h("p",{class:"small err",role:"alert"});
  var seenMap=null;
  async function listPeople(){
    if(!seenMap){var sf=await getFile(CFG.data,"seen.json",tok).catch(function(){return {data:null}});seenMap=(sf.data&&sf.data.seen)||{};}
    var ids=Object.keys(S.data.users).filter(function(k){return !S.data.users[k].removed});
    people.replaceChildren.apply(people,ids.map(function(uid){
      var u=S.data.users[uid],self=uid===S.me.uid,armed=false,body=h("div",{class:"acct-body"}),opened=false;
      var det=h("details",{class:"acct",id:"acct-"+uid},
        h("summary",{},h("span",{},h("b",{text:u.name})," · "+(u.level==="admin"?"Admin":"Walker")+(self?" · you":"")+(u.reset?" · waiting for new link":""),
          h("span",{class:"seen small muted",text:lastOnline(seenMap[uid])}))),body);
      det.addEventListener("toggle",async function(){
        if(!det.open||opened)return;opened=true;
        body.replaceChildren(h("p",{class:"small muted",text:"Loading…"}));
        var file=await getFile(CFG.data,"users/"+uid+".json",tok).catch(function(){return {data:null}}),pub=file.data&&file.data.pub;
        var state=u.reset||!file.data?"Waiting for them to use a new link.":pub?"Ready. You can swap their key without them noticing.":"They need to confirm their password once before you can swap their key. The site asks them on their next visit.";
        /* replace key */
        var nk=field("Paste their new key","rk-key-"+uid,"password",{autocomplete:"off",required:true}),
            nl=h("select",{id:"rk-level-"+uid,"aria-label":"Level"},h("option",{value:"walker",text:"Walker"}),h("option",{value:"admin",text:"Admin"})),
            rmsg=h("p",{class:"small",role:"status"}),rgo=h("button",{class:"btn solid",type:"submit",text:"Replace key"}),
            rsteps=h("div",{},keySteps(u.level==="admin"?"admin":"walker"));
        nl.value=u.level==="admin"?"admin":"walker";
        nl.addEventListener("change",function(){rsteps.replaceChildren(keySteps(nl.value))});
        var swap=pub?h("form",{onsubmit:async function(e){
          e.preventDefault();rmsg.className="small err";rmsg.textContent="";busy(rgo,true,"Replacing…");
          try{
            var t=nk.inp.value.trim();
            if(!(await keyWorks(t)))throw new Error("GitHub didn't accept that key. Check you copied all of it.");
            var letter=await postTo(pub,{token:t,level:nl.value});
            var old=await api("GET",repoPath(CFG.data)+"/contents/keys/"+uid+".json?ref=main&t="+Date.now(),null,tok).catch(function(){return null});
            await putFile(CFG.data,"keys/"+uid+".json",te.encode(JSON.stringify(letter)),old&&old.sha,"New key for "+u.name,tok);
            if(nl.value!==(u.level==="admin"?"admin":"walker")){
              S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){if(d.users[uid])d.users[uid].level=nl.value},"Set "+u.name+" to "+nl.value,tok));u=S.data.users[uid];}
            nk.inp.value="";rmsg.className="small";
            rmsg.textContent="Done. "+(self?"This device":u.name+"'s devices")+" will switch to the new key on the next visit. Then delete the old key on GitHub.";
            if(self)await checkLetterbox(true);
            busy(rgo,false,"Replace key");renderAll();
          }catch(x){say(rmsg,x);busy(rgo,false,"Replace key");}
        }},h("label",{},h("span",{class:"label",text:"Level"}),nl),
          h("div",{class:"row"},h("button",{class:"btn",type:"button",text:"Make their key on GitHub",onclick:function(){window.open(keyUrl(u.name,nl.value),"_blank","noopener")}})),
          rsteps,nk.el,rmsg,h("div",{class:"row"},rgo)):null;
        var after=h("p",{class:"small",role:"status"});
        body.replaceChildren.apply(body,[h("p",{class:"small muted",text:state}),
          swap?h("h4",{class:"label",text:"Replace key or change level"}):null,swap,
          self?null:h("div",{class:"row"},
            h("button",{class:"btn quiet",type:"button",text:"Reset sign-in",onclick:async function(){this.disabled=true;
              try{var f=await api("GET",repoPath(CFG.data)+"/contents/users/"+uid+".json?ref=main",null,tok).catch(function(){return null});
                if(f)await api("DELETE",repoPath(CFG.data)+"/contents/users/"+uid+".json",{message:"Reset sign-in",sha:f.sha,branch:"main"},tok);
                S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){if(d.users[uid])d.users[uid].reset=true},"Reset sign-in for "+u.name,tok));
              }catch(x){say(pmsg,x);}listPeople();renderAll();}}),
            h("button",{class:"btn quiet",type:"button",text:"Cut off",onclick:async function(){
              if(!armed){armed=true;this.textContent="Cut off "+u.name+"?";return;}this.disabled=true;
              try{var f=await api("GET",repoPath(CFG.data)+"/contents/users/"+uid+".json?ref=main",null,tok).catch(function(){return null});
                if(f)await api("DELETE",repoPath(CFG.data)+"/contents/users/"+uid+".json",{message:"Remove sign-in",sha:f.sha,branch:"main"},tok);
                await dropLetter(uid,tok);
                S.data=tidyData(await update(CFG.data,"data.json",BLANK_DATA,function(d){if(d.users[uid])d.users[uid].removed=true},"Remove "+u.name,tok));
                pmsg.className="small";pmsg.replaceChildren(u.name+" is off the site. To finish, delete their key on GitHub: ",h("a",{href:KEYS_URL,target:"_blank",rel:"noopener",text:"open your keys"}),".");
              }catch(x){say(pmsg,x);}listPeople();renderAll();}})),
          after].filter(Boolean));
      });
      return h("li",{},det);
    }));
  }
  /* request form address */
  var rq=field("Address of your request script","ad-req","url",{placeholder:"https://script.google.com/macros/s/…/exec"}),
      rmsg=h("p",{class:"small",role:"status"});rq.inp.value=S.admin.requestUrl||"";
  var reqForm=h("form",{onsubmit:async function(e){e.preventDefault();var v=rq.inp.value.trim();
    if(v&&!/^https:\/\/script\.google\.com\//.test(v)){rmsg.textContent="That should start with https://script.google.com/";return;}
    var ok=await saveAdmin(function(a){a.requestUrl=v},"Set request form address",rmsg);if(ok)rmsg.textContent=v?"Saved. The Ask to join button is on.":"Saved. The Ask to join button is off.";
  }},rq.el,rmsg,h("div",{class:"row"},h("button",{class:"btn",type:"submit",text:"Save address"})));

  /* split into tabs so people and links aren't one long scroll */
  var panes={
    people:h("div",{class:"ad-pane",id:"ad-pane-people"},people,pmsg,h("p",{class:"small muted",text:"Tap a name to manage that account."})),
    links:h("div",{class:"ad-pane",id:"ad-pane-links",hidden:true},h("h3",{text:"Make an invite link"}),inviteForm,out,h("h3",{text:"All links"}),pend),
    join:h("div",{class:"ad-pane",id:"ad-pane-join",hidden:true},h("p",{class:"small muted",text:"Where the Ask to join form sends its emails."}),reqForm)};
  var tabs=h("div",{class:"ad-tabs",role:"tablist"});
  [["people","People"],["links","Invite links"],["join","Ask to join"]].forEach(function(t,i){
    tabs.append(h("button",{type:"button",role:"tab",id:"ad-tab-"+t[0],"aria-selected":String(i===0),text:t[1],onclick:function(){
      tabs.querySelectorAll("button").forEach(function(b){b.setAttribute("aria-selected",String(b===this))},this);
      Object.keys(panes).forEach(function(k){panes[k].hidden=k!==t[0]});}}));
  });
  modal("Admin",tabs,panes.people,panes.links,panes.join);
  listPeople();listPending();
}

/* ---- walk day snow: light, and off for anyone who has asked for less motion ---- */
var snowOn=false,snowRaf=0,flakes=[];
function snow(on){
  var c=$("#snow");if(!c)return;
  if(on===snowOn)return;snowOn=on;c.hidden=!on;
  if(!on||calm){cancelAnimationFrame(snowRaf);return;}
  var x=c.getContext("2d"),w=0,hh=0,d=Math.min(window.devicePixelRatio||1,2),last=0;
  function size(){w=window.innerWidth;hh=window.innerHeight;c.width=w*d;c.height=hh*d;x.setTransform(d,0,0,d,0,0);}
  size();window.addEventListener("resize",size);
  flakes=[];for(var i=0;i<70;i++)flakes.push({x:Math.random()*w,y:Math.random()*hh,r:1+Math.random()*2.4,v:14+Math.random()*30,s:Math.random()*6.28,a:.35+Math.random()*.5});
  function tick(t){
    var dt=Math.min(.05,(t-last)/1000||0);last=t;
    if(!document.hidden){
      x.clearRect(0,0,w,hh);x.fillStyle="#F7ECD0";
      flakes.forEach(function(f){f.y+=f.v*dt;f.s+=dt;f.x+=Math.sin(f.s)*10*dt;if(f.y>hh+4){f.y=-4;f.x=Math.random()*w;}
        x.globalAlpha=f.a;x.beginPath();x.arc(f.x,f.y,f.r,0,6.28);x.fill();});
    }
    if(snowOn)snowRaf=requestAnimationFrame(tick);
  }
  snowRaf=requestAnimationFrame(tick);
}

/* ================= boot ================= */
function renderAll(){renderAcct();renderWalk();renderYears();renderRoll();renderWx();}
drawContours();renderAll();
/* tap the logo: cheers */
(function(){
  var h1=document.querySelector(".top h1"),logo=document.querySelector(".top .logo");
  if(!h1||!logo)return;
  h1.addEventListener("click",function(){
    logo.classList.remove("cheers");void logo.offsetWidth;logo.classList.add("cheers");
  });
})();
function atTop(){document.body.classList.toggle("attop",window.scrollY<window.innerHeight*0.35);
  var b=document.querySelectorAll("#years>article.node")[1];document.body.classList.toggle("pastnext",!!b&&b.getBoundingClientRect().top<window.innerHeight*0.75);}
atTop();window.addEventListener("scroll",atTop,{passive:true});window.addEventListener("resize",atTop);
function route(){
  var m=/^#join=([\w-]{10,})$/.exec(location.hash);
  if(m)return openJoin(m[1]);
  if(location.hash==="#setup")return openSetup();
  if(location.hash==="#admin"&&isAdmin())return openAdmin();
  if(location.hash==="#challenges"){try{history.replaceState(null,"",location.pathname+location.search)}catch(e){}chalMarkSeen(chalsForMe(chalYear()).map(function(c){return c.id}));return openChals(chalYear());}
  chalNotice();
}
load().then(route).then(function(){return checkLetterbox(false)}).then(function(sw){if(sw)return load()}).catch(function(){}).then(noteSeen);
window.addEventListener("hashchange",route);
/* notice midnight: the walk becomes an event and the next countdown starts without a reload */
var shownDay=dayStamp();
setInterval(function(){if(dayStamp()!==shownDay){shownDay=dayStamp();renderAll();}},60000);
document.addEventListener("visibilitychange",function(){if(!document.hidden&&!dlg.open)load()});
setInterval(function(){if(!document.hidden&&!dlg.open&&!$("#lb").open)load()},120000);
var ver=$("#ver");if(ver)ver.textContent="v"+CFG.version;
})();
