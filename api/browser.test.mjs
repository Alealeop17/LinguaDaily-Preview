import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildStatic } from "./build-static.mjs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const code = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(code);

function runApp({ store = new Map(), appCode = code, tokenOk = true, playbackBlocked = false, tokenDeferred = null, mediaDeferred = null } = {}) {
 const nodes = {}, requests = [], events = [], listeners={}, timers=new Map(), stats = { spoken:0, stopped:0, closed:0, mic:0, playback:0 };
 let timerId=0;const schedule=(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return {id,unref(){}}};
 const unschedule=timer=>timers.delete(timer?.id||timer);
 const fireTimer=(ms)=>{for(const [id,entry] of [...timers])if(entry.ms===ms){timers.delete(id);entry.fn()}};
 class El {
  constructor(tag) { this.tag=tag;this.style={};this.children=[];this.listeners={};this.classList={toggle(){}};this.textContent="";this.value=""; }
  set id(value) { this._id=value;nodes[value]=this; }
  get id() { return this._id; }
  append(...items) { this.children.push(...items); for (const child of items) child.parent = this; }
  get options() { return this.children; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
  replaceChildren(...items) { this.children=[...items]; }
  setAttribute(name,value) { this[name]=value; }
  addEventListener(name,cb) { this.listeners[name]=cb; }
  play() { stats.playback++;return playbackBlocked&&stats.playback===1?Promise.reject(new Error('NotAllowed')):Promise.resolve(); }
 }
 class Peer {
  constructor() { stats.peer = this; }
  addTrack() {}
  createDataChannel() { this.channel={readyState:"open",send:data=>events.push(JSON.parse(data)),close(){this.readyState="closed";this.onclose?.()}};stats.channel=this.channel;return this.channel; }
  async createOffer() { return {sdp:"v=0 mock offer"}; }
  async setLocalDescription() {}
  async setRemoteDescription() {
   this.channel.onopen?.();
   this.ontrack?.({streams:[{id:"remote-mock"}]});
  }
  close() { stats.closed++; }
 }
 const track = {enabled:true,stop(){stats.stopped++;}};
 const stream = {getTracks:()=>[track],getAudioTracks:()=>[track]};
 const navigator = {mediaDevices:{getUserMedia:async()=>{stats.mic++;return mediaDeferred?await mediaDeferred.promise:stream;}}};
 const fetchStub = async(url,options) => {
  requests.push({url,...options});
  if(url==="/api/realtime/token"&&tokenDeferred)return tokenDeferred.promise;
  if(url==="/api/realtime/token")return tokenOk
    ? {ok:true,json:async()=>({value:"ek_mock_ephemeral"})}
    : {ok:false,status:401};
  if(url==="https://api.openai.com/v1/realtime/calls")return {ok:true,text:async()=>("v=0 mock answer")};
  throw Error("Unexpected request");
 };
 const document = {
  body:new El("body"),
  querySelector:()=>nodes.modes??=new El("div"),
  createElement:tag=>new El(tag),
  getElementById:id=>(nodes[id]??=new El("div")),
  addEventListener(name,fn){listeners[name]=fn;}
 };
 const window = {
  isSecureContext:true,
  RTCPeerConnection:Peer,
  speechSynthesis:{cancel(){},getVoices(){return []},speak(){stats.spoken++;}},
  addEventListener(){}
 };
 const localStorage = {getItem:k=>store.get(k)||null,setItem:(k,value)=>store.set(k,value)};
 const qa=new Function("window","document","localStorage","navigator","RTCPeerConnection","fetch","setTimeout","clearTimeout",appCode+"\nreturn window.LinguaPreviewQA;")(
  window,document,localStorage,navigator,Peer,fetchStub,schedule,unschedule
 );
 const findText = (root,text) => {
  if(root?.textContent===text)return root;
  for(const child of root?.children||[]) { const found=findText(child,text);if(found)return found; }
  return null;
 };
 return {qa,nodes,store,stats,requests,events,findText,fireTimer,listeners,document,track};
}

test("typo is green, conjugation is red, queue survives reopening", () => {
 const store=new Map(),a=runApp({store});
 const state=a.qa.state().es[0];
 state.order = [20, 65, ...state.order.filter(task => task !== 20 && task !== 65)];
 a.qa.setPhase("practice");
 a.nodes.answer.value=a.qa.curriculum.es[0].tasks[state.active.task][1].replace("aprender","aprnder");
 a.qa.check();
 assert.equal(state.slots[0].status,"green");
 assert.equal(state.queue.length,0);
 a.qa.next();
 a.nodes.answer.value=a.qa.curriculum.es[0].tasks[state.active.task][1].replace("Quieres","Quiero");
 a.qa.check();
 assert.equal(state.slots[1].status,"red");
 assert.equal(state.queue.length,1);
 assert.equal(a.stats.spoken,0,"Written exercises must not auto-play audio");
 const reopened=runApp({store}).qa.state().es[0];
 assert.equal(reopened.slots[0].status,"green");
 assert.equal(reopened.slots[1].status,"red");
 assert.equal(reopened.queue.length,1);
});

test("realtime client starts with ephemeral key and closes all media tracks", async () => {
 const a=runApp();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview-only";
 a.nodes["preview-code"].listeners.input();
 const start=a.findText(a.nodes.app,"Начать разговор");
 assert.ok(start);
 await start.listeners.click();
 assert.equal(a.stats.mic,1);
 assert.equal(a.requests.length,2);
 assert.equal(a.requests[0].url,"/api/realtime/token");
 assert.equal(JSON.parse(a.requests[0].body).mastered,0);
 assert.equal(a.requests[1].url,"https://api.openai.com/v1/realtime/calls");
 assert.equal(a.requests[1].headers.Authorization,"Bearer ek_mock_ephemeral");
 assert.ok(a.events.some(event=>event.type==="response.create"));
 assert.ok(a.findText(a.nodes.app,"Завершить разговор"));
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
 assert.equal(a.stats.stopped,1);
 assert.equal(a.stats.closed,1);
});

test("failed token request shuts off microphone and displays access error", async () => {
 const a=runApp({tokenOk:false});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="wrong-code";
 a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 assert.ok(a.findText(a.nodes.app,"Неверный код доступа."));
 assert.equal(a.stats.stopped,1);
 assert.equal(a.stats.closed,0);
 assert.equal(a.requests.length,1);
});

test("user-selected tutor voice and style are safely persisted", async () => {
 const store=new Map(),a=runApp({store});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["tutor-style"].value="demanding";a.nodes["tutor-style"].listeners.change();
 a.nodes["tutor-voice"].value="cedar";a.nodes["tutor-voice"].listeners.change();
 a.nodes["tutor-pace"].value="normal";a.nodes["tutor-pace"].listeners.change();
 a.nodes["preview-code"].value="private";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 const req=JSON.parse(a.requests[0].body);
 assert.equal(req.style,"demanding");
 assert.equal(req.voice,"cedar");
 assert.equal(req.pace,"normal");
 assert.equal([...store.keys()].some(key=>String(store.get(key)).includes("private")),false);
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
 const reopened=runApp({store});
 reopened.nodes["mode-speak"].listeners.click();
 assert.equal(reopened.nodes["tutor-style"].value,"demanding");
 assert.equal(reopened.nodes["tutor-voice"].value,"cedar");
 assert.equal(reopened.nodes["tutor-pace"].value,"normal");
});

test("browser audio autoplay failure offers an explicit play button", async () => {
 const a=runApp({playbackBlocked:true});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 assert.ok(a.findText(a.nodes.app,"Включить звук преподавателя"));
 await a.findText(a.nodes.app,"Включить звук преподавателя").listeners.click();
 assert.equal(a.stats.playback,2);
 assert.ok(!a.findText(a.nodes.app,"Включить звук преподавателя"));
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
});

test("cancel during pending token request switches off microphone immediately", async () => {
 let resolveToken;const tokenDeferred={promise:new Promise(resolve=>resolveToken=resolve)};
 const a=runApp({tokenDeferred});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 const starting=a.findText(a.nodes.app,"Начать разговор").listeners.click();
 await Promise.resolve();await Promise.resolve();
 assert.ok(a.findText(a.nodes.app,"Отмена"));
 a.findText(a.nodes.app,"Отмена").listeners.click();
 assert.equal(a.stats.stopped,1);
 resolveToken({ok:true,json:async()=>({value:"ek_late"})});
 await starting;
 assert.equal(a.requests.length,1,"Canceled connections must never reach the calls endpoint");
});

test("preview call ends itself after ten minutes", async () => {
 const a=runApp();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 a.fireTimer(10*60*1000);
 assert.equal(a.stats.stopped,1);
 assert.equal(a.stats.closed,1);
 assert.ok(a.findText(a.nodes.app,"Пробные десять минут закончились. Можно начать следующий разговор."));
});

test("minimizing the application ends a connected call", async () => {
 const a=runApp();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 a.document.hidden=true;a.listeners.visibilitychange();
 assert.equal(a.stats.stopped,1);
 assert.equal(a.stats.closed,1);
 assert.ok(a.findText(a.nodes.app,"Разговор завершён при сворачивании приложения."));
});

test("muting microphone changes track state without closing the call", async () => {
 const a=runApp();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 a.findText(a.nodes.app,"Выключить микрофон").listeners.click();
 assert.equal(a.track.enabled,false);
 assert.ok(a.findText(a.nodes.app,"Включить микрофон"));
 a.findText(a.nodes.app,"Включить микрофон").listeners.click();
 assert.equal(a.track.enabled,true);
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
});

test("a wrong answer gets reviewed and all one hundred slots eventually become green", () => {
 const a=runApp(),s=(()=>{a.qa.setPhase("practice");return a.qa.state().es[0]})();
 let steps=0;
 while((s.slots.length<100||s.queue.length)&&steps<160){
  if(!s.active)a.qa.ensureActive();
  const model=a.qa.curriculum.es[0].tasks[s.active.task][1];
  a.nodes.answer.value=steps===0?"bad answer":model;
  a.qa.check();
  if(steps===0)assert.equal(s.slots[0].status,"red");
  a.qa.next();
  steps++;
 }
 assert.ok(steps<=160,"Review scheduling should terminate");
 assert.equal(s.slots.length,100);
 assert.equal(s.slots.filter(slot=>slot.status==="green").length,100);
 assert.equal(s.queue.length,0);
 assert.equal(s.errors,1);
 assert.ok(a.findText(a.nodes.app,"Все сто зелёные!"));
});
test("written progress and block selection persist independently for each language and lesson", () => {
 const store = new Map(), a = runApp({store}), state = a.qa.state();
 a.qa.setPhase("practice");
 a.nodes.answer.value = a.qa.curriculum.es[0].tasks[state.es[0].active.task][1];
 a.qa.check();
 a.qa.selectFirstBatch(1);
 a.nodes.answer.value = "wrong in block two";
 a.qa.check();
 a.qa.switchLesson(1);
 a.qa.setPhase("practice");
 a.nodes.answer.value = "wrong in Spanish lesson two";
 a.qa.check();
 a.nodes["pick-lang"].value = "en";
 a.nodes["pick-lang"].listeners.change();
 a.qa.setPhase("practice");
 a.nodes.answer.value = a.qa.curriculum.en[1].tasks[state.en[1].active.task][1];
 a.qa.check();
 a.qa.switchLesson(0);
 a.qa.setPhase("practice");
 a.nodes.answer.value = "wrong in English lesson one";
 a.qa.check();

 const reopened = runApp({store}).qa.state();
 assert.equal(reopened.lang, "en");
 assert.equal(reopened.lesson, 0);
 assert.equal(reopened.firstBatch, 1);
 assert.deepEqual(
  [reopened.es[0], reopened.extraFirstLesson, reopened.es[1], reopened.en[0], reopened.en[1]].map(
   block => [block.slots[0].status, block.queue.length, block.draft]
  ),
  [
   ["green", 0, state.es[0].draft],
   ["red", 1, "wrong in block two"],
   ["red", 1, "wrong in Spanish lesson two"],
   ["red", 1, "wrong in English lesson one"],
   ["green", 0, state.en[1].draft]
  ]
 );
});

test("tapping the active dialogue tab does not end a connected session", async () => {
 const a=runApp();a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 a.nodes["mode-speak"].listeners.click();
 assert.equal(a.stats.stopped,0);
 assert.ok(a.findText(a.nodes.app,"Завершить разговор"));
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
 assert.equal(a.stats.stopped,1);
});

test("Realtime grammar tool requires confirmation before writing practice", async () => {
 const store=new Map(),a=runApp({store});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value="preview";a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 const phrase={incorrect:"Ella quiero aprender español.",correct:"Ella quiere aprender español.",russian:"Она хочет изучать испанский.",explanation:"С ella используется quiere."};
 a.stats.channel.onmessage({data:JSON.stringify({
  type:"response.function_call_arguments.done",name:"record_language_error",
  call_id:"call_1",arguments:JSON.stringify(phrase)
 })});
 assert.equal(a.qa.pendingVoiceCount(),0,"Suggestions must not be persisted without consent");
 assert.ok(a.findText(a.nodes.app,"Добавить в «Пишу»"));
 assert.ok(a.events.some(e=>e.type==="conversation.item.create"&&e.item.call_id==="call_1"));
 a.findText(a.nodes.app,"Добавить в «Пишу»").listeners.click();
 assert.equal(a.qa.pendingVoiceCount(),1);
 a.nodes["mode-write"].listeners.click();
 assert.ok(a.findText(a.nodes.app,"Повторить письменно →"));
 a.findText(a.nodes.app,"Повторить письменно →").listeners.click();
 a.nodes["review-answer"].value="Ella quiero aprender español.";a.qa.checkVoiceReview();
 assert.ok(a.findText(a.nodes.app,"Попробуй ещё раз позже"));
 a.qa.nextVoiceReview();
 a.nodes["review-answer"].value="Ella quiere aprender español.";a.qa.checkVoiceReview();a.qa.nextVoiceReview();
 assert.equal(a.qa.pendingVoiceCount(),0);
 assert.equal(a.qa.state().es[0].slots.length,0,"Voice reviews must not overwrite the original 100-slot lesson");
 assert.equal(runApp({store}).qa.pendingVoiceCount(),0,"Voice review completion must persist");
});
test("invalid or discarded voice corrections are not saved", () => {
 const a=runApp();
 assert.equal(a.qa.offerVoiceMistake({incorrect:"Ella quiero",correct:"Ella quiero",russian:"Она хочет",explanation:"."}),false);
 assert.equal(a.qa.offerVoiceMistake({incorrect:"x".repeat(250),correct:"y",russian:"Она хочет",explanation:"."}),false);
 assert.equal(a.qa.pendingVoiceCount(),0);
 const valid={incorrect:"Ella quiero aprender.",correct:"Ella quiere aprender.",russian:"Она хочет учиться.",explanation:"Нужно quiere."};
 assert.equal(a.qa.offerVoiceMistake(valid),true);
 a.qa.confirmVoiceProposal(0);
 assert.equal(a.qa.pendingVoiceCount(),1);
});

test("learner can remove an accidentally saved voice error", () => {
 const a=runApp();
 const phrase={incorrect:"Ella quiero.",correct:"Ella quiere.",russian:"Она хочет.",explanation:"Нужно quiere."};
 a.qa.offerVoiceMistake(phrase);a.qa.confirmVoiceProposal(0);
 assert.equal(a.qa.pendingVoiceCount(),1);
 a.qa.startVoiceReview();a.qa.deleteVoiceReview();
 assert.equal(a.qa.pendingVoiceCount(),0);
 assert.equal(a.qa.state().es[0].slots.length,0);
});
test("a reappearing mistake reopens completed voice practice", () => {
 const a=runApp(),phrase={incorrect:"Ella quiero aprender.",correct:"Ella quiere aprender.",russian:"Она хочет учиться.",explanation:"Нужно quiere."};
 a.qa.offerVoiceMistake(phrase);a.qa.confirmVoiceProposal(0);a.qa.startVoiceReview();
 a.nodes["review-answer"].value=phrase.correct;a.qa.checkVoiceReview();a.qa.nextVoiceReview();
 assert.equal(a.qa.pendingVoiceCount(),0);
 a.qa.offerVoiceMistake(phrase);a.qa.confirmVoiceProposal(0);
 assert.equal(a.qa.pendingVoiceCount(),1);
});

test("Realtime connection timeout aborts the request and releases the microphone", async () => {
 let resolveToken;
 const tokenDeferred = {promise: new Promise(resolve => { resolveToken = resolve; })};
 const a = runApp({tokenDeferred});
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value = "preview";
 a.nodes["preview-code"].listeners.input();
 const joining = a.findText(a.nodes.app,"Начать разговор").listeners.click();
 await Promise.resolve();
 assert.equal(a.requests.length, 1);
 a.fireTimer(30000);
 assert.equal(a.requests[0].signal.aborted, true);
 assert.equal(a.stats.stopped, 1);
 assert.ok(a.findText(a.nodes.app,"Не удалось подключиться вовремя. Попробуй снова."));
 resolveToken({ok:true,json:async()=>({value:"ek_late"})});
 await joining;
 assert.equal(a.requests.length, 1);
});

test("Realtime progress uses the lesson bank when the supplemental block is selected", async () => {
 const a = runApp();
 a.qa.setPhase("practice");
 const main = a.qa.state().es[0];
 a.nodes.answer.value = a.qa.curriculum.es[0].tasks[main.active.task][1];
 a.qa.check();
 a.qa.selectFirstBatch(1);
 a.nodes.answer.value = "wrong";
 a.qa.check();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value = "preview";
 a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 const {mastered, errors} = JSON.parse(a.requests[0].body);
 assert.equal(mastered, 1);
 assert.deepEqual(errors, []);
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
});

test("a bank update remaps progress, review slots and the active draft by sentence", () => {
 const store = new Map(), original = runApp({store});
 original.qa.setPhase("practice");
 const block = original.qa.state().es[0];
 block.order = Array.from({length:100}, (_, index) => index);
 block.active.task = 0;
 original.nodes.answer.value = original.qa.curriculum.es[0].tasks[0][1];
 original.qa.check();
 original.qa.next();
 original.nodes.answer.value = "wrong answer to keep in review";
 original.qa.check();
 original.qa.next();
 original.nodes.answer.value = "my unfinished translation";
 original.nodes.answer.listeners.input();

 const revised = JSON.parse(JSON.stringify(original.qa.curriculum));
 const tasks = revised.es[0].tasks;
 tasks[0][1] += " Updated.";
 [tasks[1], tasks[25]] = [tasks[25], tasks[1]];
 [tasks[2], tasks[40]] = [tasks[40], tasks[2]];
 const appCode = code.replace(/const curriculum=.+;/, () => "const curriculum=" + JSON.stringify(revised) + ";");

 const reopened = runApp({store,appCode});
 const migrated = reopened.qa.state().es[0];
 assert.deepEqual(migrated.slots, [{task:25,status:"red"}]);
 assert.deepEqual(migrated.queue, [{task:25,slot:0,due:5}]);
 assert.equal(migrated.active.task, 40);
 assert.equal(reopened.nodes.answer.value, "my unfinished translation");
 assert.equal(migrated.checked, false);
 assert.equal(new Set(migrated.order).size, tasks.length);
 assert.deepEqual(migrated.order.slice(0, 2), [25,40]);
 assert.deepEqual(reopened.qa.state().en, original.qa.state().en);
 assert.deepEqual(runApp({store,appCode}).qa.state().es[0], migrated);

 reopened.nodes.answer.value = revised.es[0].tasks[40][1];
 reopened.qa.check();
 reopened.qa.next();
 assert.ok(![25,40].includes(migrated.active.task));
});

test("v11 saves remain available when importing compatible current progress", () => {
 const store = new Map(), first = runApp({store});
 first.qa.setPhase("practice");
 first.nodes.answer.value = "legacy draft";
 first.nodes.answer.listeners.input();
 const key = "lingua-daily-iphone-preview-v12";
 const legacyKey = "lingua-daily-iphone-preview-v11";
 const legacy = JSON.parse(store.get(key));
 for (const block of [...legacy.es, ...legacy.en, legacy.extraFirstLesson]) delete block.bank;
 const raw = JSON.stringify(legacy);
 store.delete(key);
 store.set(legacyKey, raw);

 const reopened = runApp({store});
 assert.equal(reopened.nodes.answer.value, "legacy draft");
 assert.equal(reopened.qa.state().es[0].active.task, legacy.es[0].active.task);
 assert.equal(store.get(legacyKey), raw);
 assert.equal(reopened.qa.state().es[0].bank.length, 100);
});


test("the Netlify artifact offers written practice and explains why voice is unavailable", async () => {
 const dir = await mkdtemp(join(tmpdir(), "lingua-static-"));
 const publishDir = pathToFileURL(dir + "/");
 try {
  await buildStatic(publishDir);
  assert.deepEqual((await readdir(dir)).sort(), ["_headers", "index.html", "robots.txt"]);
  const page = readFileSync(new URL("index.html", publishDir), "utf8");
  const appCode = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(appCode);
  const a = runApp({appCode});
  a.nodes["mode-speak"].listeners.click();
  assert.ok(a.findText(a.nodes.app,"Для голосового разговора нужна версия приложения с голосовым сервером."));
  assert.equal(a.findText(a.nodes.app,"Начать разговор"), null);
  assert.equal(a.nodes["preview-code"], undefined);
  assert.equal(a.stats.mic, 0);
  assert.deepEqual(a.requests, []);

  a.nodes["mode-write"].listeners.click();
  a.nodes.answer.value = "wrong answer";
  a.qa.check();
  assert.equal(a.qa.state().es[0].slots[0].status, "red");
  assert.equal(a.qa.state().es[0].queue.length, 1);
 } finally {
  await rm(dir, {recursive:true, force:true});
 }
});

async function startTestCall() {
 const a = runApp();
 a.nodes["mode-speak"].listeners.click();
 a.nodes["preview-code"].value = "preview";
 a.nodes["preview-code"].listeners.input();
 await a.findText(a.nodes.app,"Начать разговор").listeners.click();
 return a;
}

test("a brief WebRTC interruption pauses the microphone and recovers without a new token", async () => {
 const a = await startTestCall();
 const peer = a.stats.peer;
 peer.connectionState = "disconnected";
 peer.onconnectionstatechange();
 assert.equal(a.track.enabled, false);
 assert.ok(a.findText(a.nodes.app,"Связь прервалась. Ждём восстановления соединения…"));
 peer.connectionState = "connected";
 peer.onconnectionstatechange();
 a.fireTimer(8000);
 assert.equal(a.track.enabled, true);
 assert.equal(a.stats.stopped, 0);
 assert.equal(a.requests.length, 2);

 a.findText(a.nodes.app,"Выключить микрофон").listeners.click();
 peer.connectionState = "disconnected";
 peer.onconnectionstatechange();
 peer.connectionState = "connected";
 peer.onconnectionstatechange();
 assert.equal(a.track.enabled, false, "Reconnect must honor manual mute");
 a.findText(a.nodes.app,"Завершить разговор").listeners.click();
});

test("persistent ICE interruption frees the microphone and offers a fresh call", async () => {
 const a = await startTestCall();
 const peer = a.stats.peer;
 peer.iceConnectionState = "disconnected";
 peer.oniceconnectionstatechange();
 a.fireTimer(8000);
 assert.equal(a.stats.stopped, 1);
 assert.equal(a.stats.closed, 1);
 assert.ok(a.findText(a.nodes.app,"Голосовое соединение прервано. Можно начать разговор заново."));
 assert.ok(a.findText(a.nodes.app,"Начать разговор"));
 peer.iceConnectionState = "completed";
 peer.oniceconnectionstatechange();
 assert.equal(a.stats.stopped, 1);
});

test("a closed Realtime data channel ends the call even when transport is connected", async () => {
 const a = await startTestCall();
 a.stats.peer.connectionState = "connected";
 a.stats.channel.close();
 assert.equal(a.stats.stopped, 1);
 assert.equal(a.stats.closed, 1);
 assert.ok(a.findText(a.nodes.app,"Начать разговор"));
});
