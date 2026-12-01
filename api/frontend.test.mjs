import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const curriculum = JSON.parse(readFileSync(new URL("../curriculum.json", import.meta.url), "utf8"));
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "Expected the browser script to exist");

test("inline browser JavaScript compiles", () => {
  assert.doesNotThrow(() => new Script(script, {filename:"index.html:inline.js"}));
});

const gradeStart = script.indexOf("function normalize(v)");
const gradeEnd = script.indexOf("function ensureActive(){", gradeStart);
assert.ok(gradeStart >= 0 && gradeEnd > gradeStart, "Could not find pure grading functions");
const gradingSource = script.slice(gradeStart,gradeEnd) + "\nassess;";
const assess = new Script(gradingSource).runInNewContext({curriculum});

test("accepts exact translation as green", () => {
  assert.equal(assess("Ella quiere aprender español y trabajar.", "Ella quiere aprender español y trabajar.", "es").kind, "correct");
});
test("allows a missing internal letter with green warning", () => {
  const r = assess("Ella quiere aprnder español y trabajar.", "Ella quiere aprender español y trabajar.", "es");
  assert.equal(r.ok,true);
  assert.equal(r.kind,"typo");
  assert.match(r.why,/aprnder.*aprender/);
});
test("rejects wrong conjugation even if it differs by one letter", () => {
  const r = assess("Ella quiero aprender español y trabajar.", "Ella quiere aprender español y trabajar.", "es");
  assert.equal(r.ok,false);
  assert.equal(r.kind,"error");
});
test("rejects multiple mistakes and missing words", () => {
  assert.equal(assess("Ella quiero aprnder español y trabajar.", "Ella quiere aprender español y trabajar.", "es").ok,false);
  assert.equal(assess("Ella quiere español y trabajar.", "Ella quiere aprender español y trabajar.", "es").ok,false);
});
test("does not confuse regular plurals with typos", () => {
  assert.equal(assess("I want books.", "I want book.", "en").ok,false);
});
test("keeps case rules for English I and English", () => {
  assert.equal(assess("i want to learn English.", "I want to learn English.", "en").ok,false);
  assert.equal(assess("I want to learn english.", "I want to learn English.", "en").ok,false);
});
test("keeps existing Spanish gender variants", () => {
  assert.equal(assess("Nosotras queremos leer.", "Nosotros queremos leer.", "es").ok,true);
});
test("only two modes remain and Russian assignment is immediately visible", () => {
  assert.match(html,/id="mode-write">Пишу<\/button>/);
  assert.match(html,/id="mode-speak">Свободный диалог<\/button>/);
  assert.doesNotMatch(html,/id="mode-speak">Говорю/);
  assert.match(html,/card\.append\(el\('div','text-prompt',t\[0\]/);
  assert.doesNotMatch(html,/Слушать на русском/);
});
test("preserves existing local progress key and original queue data shape", () => {
  assert.match(html,/const KEY='lingua-daily-iphone-preview-v10'/);
  assert.match(html,/slots:\[\],queue:\[\],cursor:0,turns:0,errors:0/);
  assert.match(html,/s\.queue\.push\(\{task:act\.task,slot,due:s\.turns\+3\}\)/);
});
test("temporary Realtime credential flow never embeds the long-lived key in frontend", () => {
  assert.match(html,/fetch\('\/api\/realtime\/token'/);
  assert.match(html,/https:\/\/api\.openai\.com\/v1\/realtime\/calls/);
  assert.match(html,/getUserMedia/);
  assert.match(html,/new RTCPeerConnection/);
  assert.match(html,/cleanCall\(dialogueCall\)/);
  assert.doesNotMatch(html,/OPENAI_API_KEY/);
  assert.doesNotMatch(html,/localStorage\.setItem\([^)]*previewPasscode/);
});

test("accepts common internal transposition with warning", () => {
 const r=assess("Ella quiere aprneder español y trabajar.","Ella quiere aprender español y trabajar.","es");
 assert.equal(r.kind,"typo");
});
test("rejects truncated verb ending even when one character away", () => {
 assert.equal(assess("Ella quier aprender español.","Ella quiere aprender español.","es").kind,"error");
 assert.equal(assess("Ella quierex aprender español.","Ella quiere aprender español.","es").kind,"error");
 assert.equal(assess("Ella quieres aprender español.","Ella quiere aprender español.","es").kind,"error");
});
test("does not accept a different tense as an English typo", () => {
 assert.equal(assess("I went to learn English.","I want to learn English.","en").kind,"error");
 assert.equal(assess("She want to learn English.","She wants to learn English.","en").kind,"error");
});
test("preview call has a cap, a user-gesture audio fallback and pending microphone cleanup", () => {
 assert.match(html,/MAX_PREVIEW_CALL_MS=10\*60\*1000/);
 assert.match(html,/pendingDialogueStream=stream/);
 assert.match(html,/if\(pendingDialogueStream&&pendingDialogueStream!==connectedStream\)/);
 assert.match(html,/Включить звук преподавателя/);
});
test("teacher preferences are allowlisted and stored separately from learner progress", () => {
 assert.match(html,/TUTOR_PREF_KEY='lingua-daily-realtime-tutor-pref-v1'/);
 assert.match(html,/tutorChoice\(card,'Стиль преподавателя'/);
 assert.match(html,/tutorChoice\(card,'Голос преподавателя'/);
 assert.match(html,/tutorChoice\(card,'Скорость речи'/);
 assert.match(html,/body:JSON\.stringify\(\{lang,lesson:idx,errors,mastered,\.\.\.tutorPrefs\}\)/);
});

test("red conjugation error explains the exact correct Spanish form", () => {
 const r=assess("Ella quiero aprender español y trabajar.","Ella quiere aprender español y trabajar.","es");
 assert.equal(r.kind,"error");
 assert.match(r.why,/ella.*quiere.*quiero/);
});
test("red conjugation error explains the exact correct English form", () => {
 const r=assess("She want to learn English.","She wants to learn English.","en");
 assert.equal(r.kind,"error");
 assert.match(r.why,/she.*wants.*want/);
});


test("lesson one has a mnemonic for every approved Spanish word", () => {
 const data = JSON.parse(script.match(/const curriculum=(.+);/)[1]);
 const mnemonics = JSON.parse(script.match(/const firstSpanishMnemonics=(.+);/)[1]);
 const lesson = data.es[0];
 const words = [...lesson.verbs,...lesson.nouns,...lesson.adjectives,...lesson.adverbs].map(([w])=>w);
 assert.equal(words.length,60);
 assert.equal(Object.keys(mnemonics).length,60);
 for(const word of words) assert.ok(mnemonics[word]?.length>10, word);
});
function mnemonicHarness(seed={}){
 const memory=new Map(Object.entries(seed));
 const start=script.indexOf("const firstSpanishMnemonics=");
 const end=script.indexOf("function renderFirstCards",start);
 assert.ok(start>=0 && end>start);
 const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const api=new Script(script.slice(start,end)+"\n({firstCardDeck,updateFirstCard,moveFirstCard,getIndex:()=>cardIndex,getReview:()=>cardReviewOnly});").runInNewContext({localStorage,elid:()=>({})});
 return {api,memory};
}
test("card review keeps prior statuses and excludes known words",()=>{
 const {api}=mnemonicHarness({"lingua-es-lesson1-cards-v1":JSON.stringify({ser:"known",estar:"review",tener:"invalid"})});
 const lesson={verbs:[["ser",""],["estar",""],["tener",""]],nouns:[],adjectives:[],adverbs:[]};
 assert.equal(api.firstCardDeck(lesson,true).length,1);
 assert.equal(api.firstCardDeck(lesson,true)[0][0],"estar");
 api.updateFirstCard("estar","known");
 assert.equal(api.firstCardDeck(lesson,true).length,0);
 api.updateFirstCard("ser","review");
 assert.equal(api.firstCardDeck(lesson,true)[0][0],"ser");
});
test("card navigation wraps and restores progress from storage",()=>{
 const {api,memory}=mnemonicHarness({"lingua-es-lesson1-card-index-v1":"0","lingua-es-lesson1-card-review-v1":"true"});
 assert.equal(api.getReview(),true);
 api.moveFirstCard(-1,60);
 assert.equal(api.getIndex(),59);
 assert.equal(memory.get("lingua-es-lesson1-card-index-v1"),"59");
 api.moveFirstCard(1,60);
 assert.equal(api.getIndex(),0);
});

const formStart=script.indexOf("function formParts(");
const formEnd=script.indexOf("let formRounds={}");
assert.ok(formStart>=0&&formEnd>formStart);
const conjugations=new Script(script.slice(formStart,formEnd)+"\n({formParts,formAnswer,newFormRound,validFormRound,advanceFormRound});").runInNewContext();
test("all existing Spanish and English conjugation forms accept correct answers",()=>{
 const data=JSON.parse(script.match(/const curriculum=(.+);/)[1]);
 for(const lessons of Object.values(data))for(const lesson of lessons)for(const pair of lesson.forms){
  assert.equal(conjugations.formAnswer(pair[0],pair),true,pair[0]);
  assert.equal(conjugations.formAnswer(conjugations.formParts(pair).verb,pair),true,pair[0]);
  assert.equal(conjugations.formAnswer("",pair),false);
 }
});
test("conjugation drill checks Spanish accents and grammatical endings",()=>{
 assert.equal(conjugations.formAnswer("queréis",["vosotros queréis","вы хотите"]),true);
 assert.equal(conjugations.formAnswer("quereis",["vosotros queréis","вы хотите"]),false);
 assert.equal(conjugations.formAnswer("quiero",["tú quieres","ты хочешь"]),false);
 assert.equal(conjugations.formAnswer("want",["he wants","он хочет"]),false);
});
test("incorrect forms return to the queue and correct ones leave it",()=>{
 let round=conjugations.newFormRound(3);
 round=conjugations.advanceFormRound(round,false);
 assert.equal(round.pending.join(","),"1,2,0");
 for(let i=0;i<3;i++)round=conjugations.advanceFormRound(round,true);
 assert.equal(round.pending.length,0);
 assert.equal(round.correct.length,3);
 assert.equal(round.attempts,4);
 assert.equal(round.errors,1);
 assert.equal(conjugations.validFormRound(round,3),true);
 assert.equal(conjugations.validFormRound({pending:[0,0],correct:[],attempts:0,errors:0},2),false);
});
test("first Spanish lesson offers two distinct hundred-sentence batches",()=>{
 const data=JSON.parse(script.match(/const curriculum=(.+);/)[1]);
 const extra=JSON.parse(script.match(/const firstLessonExtraTasks=(.+);/)[1]);
 assert.equal(data.es[0].tasks.length,100);
 assert.equal(extra.length,100);
 for(const index of [0,1])assert.equal(new Set([...data.es[0].tasks,...extra].map(x=>x[index].toLowerCase())).size,200);
});
test("the two first-lesson batches preserve independent drafts after switching and reloading",()=>{
 const data=JSON.parse(script.match(/const curriculum=(.+);/)[1]);
 const extra=JSON.parse(script.match(/const firstLessonExtraTasks=(.+);/)[1]);
 const memory=new Map();
 const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
 const from=script.indexOf("const MAX=100"),to=script.indexOf("function el(t,cls,txt)");
 assert.ok(from>=0&&to>from);
 const boot=()=>new Script(script.slice(from,to)+"\n({saved,state,practiceTasks,selectFirstBatch,persist});").runInNewContext({curriculum:data,firstLessonExtraTasks:extra,localStorage,document:{getElementById:()=>({})},KEY:"lingua-daily-iphone-preview-v11",cancelAudio:()=>{},clearFormView:()=>{},render:()=>{}});
 let api=boot();api.state().draft="first";api.persist();api.selectFirstBatch(1);api.state().draft="second";api.persist();
 api.selectFirstBatch(0);assert.equal(api.state().draft,"first");assert.equal(api.practiceTasks(),data.es[0].tasks);
 api.selectFirstBatch(1);assert.equal(api.practiceTasks(),extra);
 api=boot();assert.equal(api.saved.firstBatch,1);assert.equal(api.state().draft,"second");
 api.selectFirstBatch(0);assert.equal(api.state().draft,"first");
});
