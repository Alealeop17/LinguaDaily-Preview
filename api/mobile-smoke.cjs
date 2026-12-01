const { chromium, webkit, devices } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
 const engine = process.env.LINGUA_BROWSER_EXECUTABLE ? chromium : webkit;
 const browser = await engine.launch({executablePath:process.env.LINGUA_BROWSER_EXECUTABLE});
 try {
  for (const width of [320, 375, 390, 430]) {
   const page = await browser.newPage({...devices['iPhone 13'], viewport:{width,height:844}});
   const errors=[];
   page.on('pageerror', e=>errors.push(e.message));
   await page.addInitScript(()=>{
    window.spoken=[];
    const voices = [
     {voiceURI:'es-default', name:'Spain', lang:'es-ES'}, {voiceURI:'es-alt', name:'Mexico', lang:'es-MX'},
     {voiceURI:'en-default', name:'Britain', lang:'en-GB'}, {voiceURI:'en-alt', name:'America', lang:'en-US'}
    ];
    Object.defineProperties(window, {
     speechSynthesis: {value: {
      cancel() {},
      getVoices: () => voices,
      speak: u => spoken.push({text:u.text, lang:u.lang, voice:u.voice?.voiceURI, rate:u.rate})
     }},
     SpeechSynthesisUtterance: {value: class {constructor(text){this.text=text}}}
    });
   });
   await page.goto(process.env.LINGUA_PREVIEW_URL || 'http://localhost:3100');
   const btn=(name)=>page.getByRole('button',{name,exact:typeof name==='string'});
   const head=()=>page.locator('h1').first().innerText();
   const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
   const first=await head();
   await btn('Послушать: '+first).click();
   assert.deepEqual(await page.evaluate(()=>window.spoken), [
    {text:first,lang:'es-ES',voice:'es-default',rate:0.68*0.86}
   ]);
   await btn('Знаю').click(); await btn('← Назад').click(); assert.equal(await head(),first);
   assert.ok(await page.getByText('Отмечено: знаю. Можно изменить.').isVisible());
   await btn('Повторить').click(); await btn('Только на повторение (1)').click();
   await page.reload(); assert.equal(await head(),first); assert.ok(await btn('Все слова').isVisible());
   await fit();
   await btn('К спряжению querer →').click(); await btn(/Тренировать спряжение/).click();
   const form=page.locator('#form-answer'); await form.fill('incorrecto'); await form.press('Enter');
   assert.ok(await page.getByText('Нужно повторить',{exact:true}).isVisible());
   await btn('Далее →').click(); assert.match(await page.locator('.text-prompt').innerText(),/tú/);
   await page.reload(); await btn(/Тренировать спряжение/).click(); assert.match(await page.locator('.text-prompt').innerText(),/tú/);
   await fit();
   await btn('Пишу').click();
   await page.locator('#answer').fill('wrong');
   await btn('Проверить').click();
   await btn('Блок 2 · 0/100').click();
   await page.locator('#answer').fill('draft');
   await page.reload(); assert.equal(await page.locator('#answer').inputValue(),'draft');
   await btn('Блок 1 · 0/100').click(); assert.ok(await page.getByText('Ошибка записана.',{exact:true}).isVisible());
   await btn('⚙ Настроить голос').click();
   await page.getByLabel('Выбор голоса').selectOption('es-alt');
   await page.getByLabel('Скорость иностранной речи').selectOption('1');
   await btn('▶ Послушать пример').click(); await fit();
   await btn('Закрыть справку').click();
   await page.getByRole('combobox',{name:'Язык',exact:true}).selectOption('en');
   const englishWord = await head();
   await btn('Послушать: '+englishWord).click();
   await btn('Пишу').click(); assert.equal(await page.locator('#answer').inputValue(),'');
   await btn('⚙ Настроить голос').click(); await page.getByLabel('Выбор голоса').selectOption('en-alt');
   await page.getByLabel('Скорость иностранной речи').selectOption('0.86');
   await btn('▶ Послушать пример').click();
   const spoken=await page.evaluate(()=>window.spoken);
   assert.deepEqual(spoken, [
    {text:'Quiero aprender español.',lang:'es-ES',voice:'es-alt',rate:0.58},
    {text:englishWord,lang:'en-GB',voice:'en-default',rate:0.68},
    {text:'I want to learn English.',lang:'en-GB',voice:'en-alt',rate:0.58*0.86}
   ]);
   await page.reload(); await btn('⚙ Настроить голос').click();
   assert.equal(await page.getByLabel('Выбор голоса').inputValue(),'en-alt');
   assert.equal(await page.getByLabel('Скорость иностранной речи').inputValue(),'0.86');
   await fit(); assert.deepEqual(errors,[]);
   console.log(width+'px: cards, conjugation, block persistence, TTS parameters and layout passed');
   await page.close();
  }
 } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1});
