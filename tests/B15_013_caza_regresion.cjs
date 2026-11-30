'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const device = process.env.TEST_DEVICE === 'mobile' ? 'mobile' : 'desktop';
const url = process.env.TEST_URL || 'https://marquezmauricio659-debug.github.io/guardian-ruinas-beta/b15-013-caza-real/';
const dir = path.resolve('test-results/b15-013', device);
fs.mkdirSync(dir, { recursive: true });
const checks = [];
const errors = [];
let browser;
let page;
const check = async (name, fn) => {
  try { await fn(); checks.push({ name, status: 'PASS' }); console.log('PASS', name); }
  catch (error) { checks.push({ name, status: 'FAIL', error: String(error) }); console.error('FAIL', name, error); }
};
const ready = async () => {
  await page.waitForFunction(() => typeof openPracticeMap === 'function' && typeof window.__startHuntCombatTest === 'function', null, { timeout: 20000 });
};
const openPractice = async () => {
  await page.evaluate(() => {
    if (document.getElementById('huntLootDialog')?.open) closeHuntLoot();
    if (document.getElementById('cityView') && !document.getElementById('cityView').hidden) backToCityMap();
    openPracticeMap();
  });
  await page.locator('#levelMap').waitFor({ state: 'visible' });
};
(async () => {
 try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: device === 'mobile' ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    isMobile: device === 'mobile',
    hasTouch: device === 'mobile'
  });
  page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // Diagnóstico temporal: conservar la URL exacta de cada recurso HTTP fallido.
  page.on('response', response => { if (response.status() >= 400) console.error('HTTP_DIAGNOSTIC', response.status(), response.url()); });
  page.on('requestfailed', request => console.error('REQUEST_DIAGNOSTIC', request.url(), request.failure()?.errorText));
  page.setDefaultTimeout(12000);
  await check('Página experimental y scripts cargan', async () => {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    assert(response && response.ok(), 'HTTP ' + (response && response.status()));
    await ready();
    assert(await page.locator('#mainMenu').isVisible());
  });
  await check('Mapa de práctica abre sin tocar partidas reales', async () => {
    await openPractice();
    assert(await page.locator('#levelMap').isVisible());
    assert.equal(await page.locator('#levelNodes button[data-level]').count(), 5);
  });
  await check('Mapa regional del ciervo: imagen disponible y caza no marcada en preparacion', async () => {
    await openPractice();
    const imageUrl = new URL('mapa-varkhul-caza-ciervo.png', url).href;
    const response = await page.request.get(imageUrl);
    assert(response.ok(), 'El mapa del ciervo falta en la rama publica: HTTP ' + response.status());
    const image = await page.evaluate(async source => {
      const img = new Image(); img.src = source;
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight };
    }, imageUrl);
    assert(image.width >= 1400 && image.height >= 800, 'No se subio el mapa regional completo');
    const css = await page.locator('.map-art').evaluate(el => getComputedStyle(el).backgroundImage);
    assert(css.includes('mapa-varkhul-caza-ciervo.png'), 'El mapa no utiliza el nuevo recurso');
    const match = css.match(/url\(["']?([^"')]+)["']?\)/);
    assert(match, 'Fondo regional sin URL');
    const resolved = new URL(match[1], new URL('../b15-013/', url)).href;
    assert.equal(resolved, imageUrl, 'La ruta CSS del fondo apunta fuera de la carpeta del recurso');
    const label = await page.locator('#levelNodes .level-stop button[data-hunt]').locator('..').locator('.level-label small').innerText();
    assert.equal(label.trim(), 'Disponible');
  });
  await check('Mapa: seis centros alineados, seleccion por clic y estados de progreso', async () => {
    await openPractice();
    const expected=[[19,69.3],[36.4,46.1],[54,34.7],[70.7,41.4],[86.2,22],[13.3,18.5]];
    const nodes=page.locator('#levelNodes .level-stop button');
    assert.equal(await nodes.count(),6);
    const geometry=await page.evaluate(()=>{const m=document.querySelector('.map-art'),r=m.getBoundingClientRect();return [...document.querySelectorAll('#levelNodes .level-stop button')].map(b=>{const q=b.getBoundingClientRect();return {x:100*(q.x+q.width/2-r.x-m.clientLeft)/m.clientWidth,y:100*(q.y+q.height/2-r.y-m.clientTop)/m.clientHeight,w:q.width,h:q.height}})});
    console.log('MAP_GEOMETRY',JSON.stringify(geometry));
    for(let i=0;i<6;i++){assert(Math.abs(geometry[i].x-expected[i][0])<0.8);assert(Math.abs(geometry[i].y-expected[i][1])<0.8);assert(geometry[i].w>=44&&geometry[i].h>=44);}
    await page.screenshot({path:path.join(dir,'mapa-ciervo.png'),fullPage:true});
    for(let i=1;i<=5;i++){await page.locator('button[data-level="'+i+'"]').click();assert.equal(await page.evaluate(()=>selectedMapLevel),i);}
    await page.locator('button[data-hunt]').click();assert.equal(await page.evaluate(()=>selectedMapLevel),7);
    assert.equal(await page.locator('#mapAction').innerText(),'Entrar a Caza occidental');
    await page.locator('#castleEntry').click();assert.equal(await page.evaluate(()=>selectedMapLevel),6);
    await openPractice();
  });
  await check('Mapa campaña: estados reales sobre carteles impresos y bloqueos intactos', async () => {
    await openPractice();
    const original=await page.evaluate(()=>localStorage.getItem(slotKey(1)));
    try {
      await page.evaluate(()=>{
        const saved=readSlot(4);
        localStorage.setItem(slotKey(1),JSON.stringify({...saved,label:'Ensayo de estados',profile:defaultProfile('knight'),state:{...saved.state,encounter:1,over:false,won:false},levelProgress:{version:3,completed:[1]}}));
        openLevelMap(1);
      });
      const states=await page.evaluate(()=>[...document.querySelectorAll('#levelNodes .level-stop')].map(n=>({text:n.querySelector('small').textContent,disabled:n.querySelector('button').disabled,opacity:getComputedStyle(n.querySelector('.level-label')).opacity})));
      assert.deepEqual(states.map(x=>x.text),['Completado','Disponible','Bloqueado','Bloqueado','Bloqueado','Tras nivel 5']);
      assert.deepEqual(states.map(x=>x.disabled),[false,false,true,true,true,true]);
      assert.deepEqual(states.map(x=>x.opacity),['1','0','1','1','1','1']);
      assert(await page.locator('#castleEntry').evaluate(e=>e.classList.contains('locked')));
      await page.screenshot({path:path.join(dir,'mapa-campana.png'),fullPage:true});
      if(device==='mobile'){
        await page.locator('.map-scroll').evaluate(e=>e.scrollLeft=e.scrollWidth);
        await page.screenshot({path:path.join(dir,'mapa-campana-derecha.png'),fullPage:true});
      }
    } finally {
      await page.evaluate(value=>{if(value===null)localStorage.removeItem(slotKey(1));else localStorage.setItem(slotKey(1),value)},original);
      await openPractice();
    }
  });
  await check('Ciudad usa imagen definitiva, con 7 recuadros y acceso directo', async () => {
    await page.evaluate(() => enterMapCity());
    assert(await page.locator('#cityView').isVisible());
    assert.match(await page.locator('#cityNavigationHint').innerText(), /Elegí un edificio en la imagen o desde los accesos directos/);
    const image = page.locator('.city-scene img');
    await image.evaluate(img => img.decode());
    const data = await image.evaluate(img => ({ src: img.currentSrc, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }));
    assert(data.naturalWidth > 500 && data.naturalHeight > 300, 'imagen no cargada: ' + JSON.stringify(data));
    assert(data.src.includes('file_00000000cc30820eb3ca15d822e7785a.png'), 'ilustración provisional en ciudad');
    const expected=await page.evaluate(()=>CITY_LOCATIONS.length);
    assert.equal(await page.locator('.city-hotspot').count(), expected);
    assert.equal(await page.locator('#cityAccessList button').count(), expected);
    await page.screenshot({ path: path.join(dir, 'ciudad.png'), fullPage: true });
  });
  await check('7 recuadros clicables aun con marcos visibles', async () => {
    await page.locator('#cityShowAllFrames').click();
    for (const name of await page.evaluate(()=>CITY_LOCATIONS.map(x=>x.name))) {
      const hotspot = page.locator('.city-hotspot', { has: page.locator('span.sr-only', { hasText: name }) });
      await hotspot.click({ timeout: 12000 });
      assert.equal((await page.locator('#cityBuildingTitle').innerText()).trim(), name);
      await page.locator('#cityBuilding > button').click();
      assert(await page.locator('#citySelection').isVisible());
    }
  });
  await check('7 accesos directos conservados', async () => {
    for (const name of await page.evaluate(()=>CITY_LOCATIONS.map(x=>x.name))) {
      await page.locator('#cityAccessList button', { hasText: name }).click();
      assert.equal((await page.locator('#cityBuildingTitle').innerText()).trim(), name);
      await page.locator('#cityBuilding > button').click();
    }
  });
  await check('Mercado muestra precios, inventario y saldo sin errores', async () => {
    await page.locator('#cityAccessList button', { hasText: 'Mercado' }).click();
    await page.locator('#marketEnter').click();
    const image=page.locator('#marketInteriorImage');
    await image.evaluate(img=>img.decode());
    const data=await image.evaluate(img=>({src:img.currentSrc,w:img.naturalWidth,h:img.naturalHeight}));
    assert(data.src.endsWith('/b15-013-caza-real/mercado-varkhul-interior.webp')&&data.w>1000&&data.h>600);
    const duplicates=await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return [...new Set(ids.filter((id,i)=>ids.indexOf(id)!==i))];});
    assert.deepEqual(duplicates,[],'Identificadores DOM duplicados');
    assert(await page.locator('#marketCatalog').isVisible());
    assert(!(await page.locator('#cityMarketInventoryPanel').isVisible()));
    assert(!(await page.locator('.city-scene').isVisible()));
    const artRect=()=>image.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
    const originalArt=await artRect();
    assert.equal(await image.evaluate(e=>getComputedStyle(e).objectFit),device==='desktop'?'cover':'contain','Ajuste de fondo por dispositivo');
    const assertOverlay=async selector=>{
      const panel=page.locator(selector);
      const r=await panel.boundingBox();
      assert(r&&r.x>=originalArt.x-1&&r.y>=originalArt.y-1&&r.x+r.width<=originalArt.x+originalArt.width+1&&r.y+r.height<=originalArt.y+originalArt.height+1,'Panel fuera de la escena');
      assert.deepEqual(await artRect(),originalArt,'El panel no debe cambiar la geometría de la imagen');
    };
    assert(originalArt.width>=await page.evaluate(()=>document.documentElement.clientWidth)-2,'La escena no ocupa el ancho disponible');
    assert(originalArt.height>=await page.evaluate(()=>innerHeight)-2,'La escena no ocupa el alto disponible');
    await assertOverlay('#marketCatalog');
    await page.screenshot({path:path.join(dir,'mercado-interior.png'),fullPage:true});
    await page.locator('#marketCatalogToggle').click();
    assert(await page.locator('#marketCatalog').isVisible());
    assert.match(await page.locator('#marketCatalog').innerText(),/Saldo:/);
    assert.match(await page.locator('#marketCatalog').innerText(),/20 cobres/);
    assert.match(await page.locator('#marketCatalog').innerText(),/35 cobres/);
    assert.equal(await page.locator('#marketCatalog button[id^="marketBuy"]').count(),2);
    await page.screenshot({path:path.join(dir,'mercado-catalogo.png'),fullPage:true});
    await page.locator('#marketInventoryToggle').click();
    assert(!(await page.locator('#marketCatalog').isVisible()));
    assert(await page.locator('#cityMarketInventoryPanel').isVisible());
    assert.match(await page.locator('#cityMarketInventoryPanel').innerText(),/Inventario:/);
    assert.match(await page.locator('#cityMarketInventoryPanel').innerText(),/Saldo:/);
    await assertOverlay('#cityMarketInventoryPanel');
    await page.screenshot({path:path.join(dir,'mercado-inventario.png'),fullPage:true});
    await page.locator('#marketPanorama').click();
    assert(!(await page.locator('#cityMarketInventoryPanel').isVisible()));
    assert(!(await page.locator('#marketCatalog').isVisible()));
    assert(!(await page.locator('#marketNavigation').isVisible()));
    assert(await page.locator('#marketInteriorImage').isVisible());
    assert(await page.locator('#marketRestore').isVisible());
    assert.deepEqual(await artRect(),originalArt,'Ocultar interfaz no debe cambiar la imagen');
    assert(!(await page.locator('#cityBuildingTitle').isVisible()));
    assert(!(await page.locator('#cityBuilding > button').isVisible()));
    await page.screenshot({path:path.join(dir,'mercado-panorama.png'),fullPage:true});
    await page.locator('#marketRestore').click();
    assert(await page.locator('#cityMarketInventoryPanel').isVisible());
    assert(!(await page.locator('#marketCatalog').isVisible()));
    await page.locator('#marketCatalogToggle').click();
    await page.locator('#marketPanorama').click();
    await page.locator('#marketRestore').click();
    assert(await page.locator('#marketCatalog').isVisible());
    assert(!(await page.locator('#cityMarketInventoryPanel').isVisible()));
    await page.locator('#cityBuilding > button').click();
    assert(await page.locator('.city-scene').isVisible());
    assert(await page.locator('#citySelection').isVisible());
    await page.evaluate(() => backToCityMap());
  });
  await check('Mercado interior: compras por clic, saldo insuficiente y persistencia', async () => {
    await openPractice();
    await page.evaluate(()=>{const saved=readSlot(4);saved.profile.coins=55;saved.profile.potionStock={medium:2,large:1};localStorage.setItem(slotKey(4),JSON.stringify(saved));enterMapCity();});
    await page.locator('#cityAccessList button',{hasText:'Mercado'}).click();
    await page.locator('#marketEnter').click();
    await page.locator('#marketCatalogToggle').click();
    await page.locator('#marketBuyMedium').click();
    assert.match(await page.locator('#cityShopMessage').innerText(),/guardada/i);
    await page.locator('#marketBuyLarge').click();
    assert.match(await page.locator('#cityShopMessage').innerText(),/guardada/i);
    await page.locator('#marketBuyMedium').click();
    assert.match(await page.locator('#cityShopMessage').innerText(),/suficientes monedas/i);
    const state=await page.evaluate(()=>readSlot(4).profile);
    assert.equal(state.coins,0);assert.equal(state.potionStock.medium,3);assert.equal(state.potionStock.large,2);
    await page.locator('#marketInventoryToggle').click();
    assert.equal(await page.locator('#marketStockMedium').innerText(),'3');
    assert.equal(await page.locator('#marketStockLarge').innerText(),'2');
    assert.match(await page.locator('#marketInventoryBalance').innerText(),/0 cobres equivalentes/);
    const geometry=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,controls:[...document.querySelectorAll('.market-nav button,#cityBuilding > button')].map(b=>{const r=b.getBoundingClientRect(),s=getComputedStyle(b);return{height:r.height,color:s.color,bg:s.backgroundColor};})}));
    assert(geometry.scroll<=geometry.width+1,'desbordamiento horizontal en mercado');
    for(const c of geometry.controls){assert(c.height>=44);assert.notEqual(c.color,c.bg);}
    await page.reload({waitUntil:'domcontentloaded'});await ready();
    const persisted=await page.evaluate(()=>readSlot(4).profile);
    assert.equal(persisted.coins,0);assert.equal(persisted.potionStock.medium,3);assert.equal(persisted.potionStock.large,2);
    await openPractice();await page.evaluate(()=>enterMapCity());
    await page.locator('#cityAccessList button',{hasText:'Mercado'}).click();await page.locator('#marketEnter').click();
    assert(await page.locator('#marketCatalog').isVisible());assert(!(await page.locator('#cityMarketInventoryPanel').isVisible()));
    await page.locator('#cityBuilding > button').click();await page.evaluate(()=>backToCityMap());
  });
  await check('Caza inicia con 3 enemigos y permite ataque', async () => {
    await openPractice();
    const started = await page.evaluate(() => window.__startHuntCombatTest());
    assert.equal(started, true);
    assert.equal(await page.locator('#huntThird').count(), 1);
    assert(await page.locator('#appSurface').isVisible());
    const state = await page.evaluate(() => ({ round: s.huntRound, n: s.enemies.length, hunt: s.huntTest, slots: activeSlot }));
    assert.equal(state.round, 1); assert.equal(state.n, 3); assert.equal(state.hunt, true);
    await page.screenshot({ path: path.join(dir, 'caza.png'), fullPage: true });
    await page.locator('#attack').click();
    await page.waitForFunction(() => typeof busy !== 'undefined' && !busy, { timeout: 20000 });
  });
  await check('Cada criatura derrotada otorga material, no cobre', async () => {
    const data = await page.evaluate(() => {
      const before = profile.coins;
      s.enemies.forEach(e => { e.hp = 0; awardKill(e); });
      return { before, after: profile.coins, loot: s.huntLoot };
    });
    assert.equal(data.after, data.before);
    assert.equal(data.loot.wolf, 1); assert.equal(data.loot.fox, 1); assert.equal(data.loot.lynx, 1);
  });
  await check('Retirada muestra botín, imágenes y vuelve al mapa', async () => {
    await page.evaluate(() => { s.over = false; s.won = false; retreatHunt(); });
    assert(await page.locator('#huntLootDialog').isVisible());
    assert.equal(await page.locator('.hunt-loot-card').count(), 3);
    for (const img of await page.locator('.hunt-loot-card img').all()) {
      await img.evaluate(element => element.decode());
      assert((await img.evaluate(element => element.naturalWidth)) > 0);
    }
    await page.screenshot({ path: path.join(dir, 'botin-retirada.png'), fullPage: true });
    await page.locator('#huntLootDialog button').click();
    assert(await page.locator('#levelMap').isVisible());
  });
  await check('Retirada tras victoria: clic real, botín y guardado intacto', async () => {
    await openPractice();
    const before=await page.evaluate(()=>localStorage.getItem(slotKey(4)));
    try {
      assert(await page.evaluate(()=>window.__startHuntCombatTest()));
      // Preparar el último golpe sin alterar el resultado de la victoria.
      await page.evaluate(()=>{
        s.enemies.slice(1).forEach(e=>{e.hp=0;awardKill(e);});
        s.enemies[0].hp=1;s.target=0;s.over=false;s.won=false;render();
      });
      await page.locator('#attack').click();
      await page.waitForFunction(()=>!busy&&s.won&&s.over);
      assert(await page.locator('#modal').isVisible());
      await page.locator('#close').click();
      assert(await page.locator('#huntRetreat').isEnabled());
      await page.locator('#huntRetreat').click();
      await page.locator('#huntLootDialog').waitFor({state:'visible',timeout:3000});
      assert.match(await page.locator('#huntLootTitle').innerText(),/Retirada/);
      assert.equal(await page.locator('.hunt-loot-card').count(),3);
      await page.screenshot({path:path.join(dir,'botin-retirada-victoria.png'),fullPage:true});
      await page.locator('#huntLootDialog button').click();
      assert(await page.locator('#levelMap').isVisible());
      assert.equal(await page.evaluate(()=>localStorage.getItem(slotKey(4))),before);
    } finally {
      await page.evaluate(()=>{for(const id of ['modal','huntLootDialog']){const d=document.getElementById(id);if(d?.open)d.close();}openPracticeMap();});
    }
  });
  await check('Botín permanece entre encuentros y victoria muestra resumen', async () => {
    await openPractice();
    assert(await page.evaluate(() => window.__startHuntCombatTest()));
    const rounds = await page.evaluate(() => {
      s.enemies.forEach(e => { e.hp = 0; awardKill(e); });
      s.won = true; s.over = true;
      nextEncounter();
      const second = { round: s.huntRound, loot: { ...s.huntLoot } };
      s.enemies.forEach(e => { e.hp = 0; awardKill(e); });
      s.won = true; s.over = true;
      nextEncounter();
      const third = { round: s.huntRound, loot: { ...s.huntLoot } };
      s.enemies.forEach(e => { e.hp = 0; awardKill(e); });
      s.won = true; s.over = true;
      nextEncounter();
      return { second, third };
    });
    assert.equal(rounds.second.round, 2);
    assert.equal(rounds.third.round, 3);
    assert.equal(rounds.second.loot.wolf, 1);
    assert.equal(rounds.third.loot.wolf, 2);
    assert(await page.locator('#huntLootDialog').isVisible());
    assert.equal(await page.locator('.hunt-loot-card').count(), 4);
    await page.screenshot({ path: path.join(dir, 'botin-victoria.png'), fullPage: true });
    await page.locator('#huntLootDialog button').click();
    assert(await page.locator('#levelMap').isVisible());
  });
  await check('Catálogos íntegros: 5 niveles, bestiario, 3 héroes y 7 edificios', async () => {
    const data=await page.evaluate(() => ({
      levels: LEVEL_CATALOG.map(x=>({id:x.id,name:x.name})),
      enemies:Object.entries(roster).map(([id,x])=>({id,hp:x.hp,attack:x.attack,name:x.name})),
      heroes:Object.keys(classes),
      cities:CITY_LOCATIONS.map(x=>({id:x.id,name:x.name,x:x.x,y:x.y,w:x.w,h:x.h})),
      hunts:[1,2,3].map(round=>huntEnemies(round).map(x=>x.art)),
      materialKeys:Object.keys(HUNT_LOOT)
    }));
    assert(data.levels.length>=5);
    assert.deepEqual(data.levels.map(x=>x.id),Array.from({length:data.levels.length},(_,i)=>i+1));
    assert.deepEqual(data.heroes.sort(),['archer','knight','ninja']);
    assert(data.cities.length>=7);
    assert.equal(new Set(data.cities.map(x=>x.id)).size,7);
    for(const city of data.cities) {
      assert(city.name && city.w>0 && city.h>0 && city.x>=0 && city.x<=100 && city.y>=0 && city.y<=100);
    }
    assert(data.enemies.length>=4);
    for(const enemy of data.enemies.filter(x=>x.id!=='empty')) assert(enemy.id&&enemy.name&&Number.isFinite(enemy.hp)&&enemy.hp>0);
    assert(data.enemies.some(x=>x.id==='empty'&&x.hp===0),'Debe conservarse el marcador técnico de encuentro vacío');
    assert.deepEqual(data.hunts.map(x=>x.length),[3,3,3]);
    for(const key of ['boar','fox','lynx','wolf'])assert(data.materialKeys.includes(key));
  });
  await check('Habilidades de 3 héroes: equipar, mejorar, modal y cambio', async () => {
    await openPractice();
    await page.evaluate(() => window.__startHuntCombatTest());
    const data=await page.evaluate(() => {
      profile.points=12;
      const before=profile.points;
      openSkillsPanel();
      const opened=document.getElementById('skillsDialog').open;
      improveSkill(0);equipSkill(1);
      const knight={levels:[...profile.skills.knight.levels],equipped:profile.skills.knight.equipped};
      closeSkillsPanel();
      openPartyPanel();
      const partyOpen=document.getElementById('partyDialog').open;
      selectPartyCharacter('archer');
      improveSkill(1);equipSkill(2);
      const archer={levels:[...profile.skills.archer.levels],equipped:profile.skills.archer.equipped};
      changeClass('ninja');improveSkill(2);equipSkill(1);
      const ninja={levels:[...profile.skills.ninja.levels],equipped:profile.skills.ninja.equipped};
      return {opened,partyOpen,before,after:profile.points,knight,archer,ninja,active:profile.classId,partyClosed:!document.getElementById('partyDialog').open};
    });
    assert(data.opened&&data.partyOpen&&data.partyClosed);
    assert.equal(data.after,data.before-3);
    assert.equal(data.knight.equipped,1);assert.equal(data.knight.levels[0],2);
    assert.equal(data.archer.equipped,2);assert.equal(data.archer.levels[1],2);
    assert.equal(data.ninja.equipped,1);assert.equal(data.ninja.levels[2],2);
    assert.equal(data.active,'ninja');
    await page.screenshot({path:path.join(dir,'habilidades-equipo.png'),fullPage:true});
    await page.evaluate(() => retreatHunt());
    await page.locator('#huntLootDialog button').click();
  });
  await check('Compra real: descuenta 20 cobres, suma una poción y persiste', async () => {
    await openPractice();
    const result=await page.evaluate(() => {
      const saved=readSlot(4);
      saved.profile.coins=100;
      saved.profile.potionStock={medium:2,large:1};
      localStorage.setItem(slotKey(4),JSON.stringify(saved));
      enterMapCity();openCityLocation('mercado');openMarketInterior();showMarketPanel('catalog');
      buyCityPotion('medium');
      const after=readSlot(4).profile;
      const message=document.getElementById('cityShopMessage').textContent;
      return {coins:after.coins,medium:after.potionStock.medium,large:after.potionStock.large,message};
    });
    assert.equal(result.coins,80);
    assert.equal(result.medium,3);
    assert.equal(result.large,1);
    assert.match(result.message,/guardada/i);
    await page.reload({waitUntil:'domcontentloaded'});await ready();
    const persisted=await page.evaluate(() => readSlot(4).profile);
    assert.equal(persisted.coins,80);assert.equal(persisted.potionStock.medium,3);
  });
  await check('Guardar/exportar/importar partida y rechazar JSON inválido', async () => {
    const data=await page.evaluate(() => {
      const p=defaultProfile('knight');
      const saved=readSlot(4);
      localStorage.setItem(slotKey(1),JSON.stringify({...saved,profile:p,label:'Automática',state:{...saved.state,enemies:saved.state.enemies.slice(0,2)}}));
      showSlots('continue');document.getElementById('transferSlot').value='1';
      return readSlot(1).label;
    });
    assert.equal(data,'Automática');
    const [download]=await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(()=>downloadPortableSave())
    ]);
    assert.match(download.suggestedFilename(),/espacio-1\.json/);
    const filename=path.join(dir,'partida-prueba.json');
    await download.saveAs(filename);
    const exported=JSON.parse(fs.readFileSync(filename,'utf8'));
    assert.equal(exported.format,'guardian-ruinas-b15-012');
    assert.equal(exported.data.label,'Automática');
    await page.evaluate(() => {localStorage.removeItem(slotKey(1));});
    await page.locator('input[type=file][accept*="json"]').setInputFiles(filename);
    await page.waitForFunction(()=>document.getElementById('transferStatus').textContent.includes('importada'));
    assert.equal(await page.evaluate(()=>readSlot(1).label),'Automática');
    const bad=path.join(dir,'invalido.json');
    fs.writeFileSync(bad,'{"incorrecto":true}');
    await page.locator('input[type=file][accept*="json"]').setInputFiles(bad);
    await page.waitForFunction(()=>document.getElementById('transferStatus').textContent.includes('No se importó'));
    assert.equal(await page.evaluate(()=>readSlot(1).label),'Automática');
  });
  await check('Derrota total: sin materiales y regreso al mapa', async () => {
    await openPractice();
    assert(await page.evaluate(()=>window.__startHuntCombatTest()));
    await page.evaluate(() => {
      s.huntLoot={wolf:1};
      s.fallen=['knight','archer'];
      profile.classId='ninja';
      s.hp=0;s.over=false;s.won=false;
      outcome();
      finishHuntLoot('defeat');
    });
    assert(await page.locator('#huntLootDialog').isVisible());
    assert.equal(await page.locator('.hunt-loot-card').count(),0);
    await page.locator('#huntLootDialog button').click();
    assert(await page.locator('#levelMap').isVisible());
  });
  await check('Aislamiento de guardado: la caza no modifica la campaña', async () => {
    await openPractice();
    const result=await page.evaluate(()=>{
      const before=localStorage.getItem(slotKey(4));
      window.__startHuntCombatTest();
      awardKill(s.enemies[0]);
      persist();
      const during=localStorage.getItem(slotKey(4));
      retreatHunt();
      const after=localStorage.getItem(slotKey(4));
      return {before,during,after};
    });
    assert.equal(result.during,result.before);
    assert.equal(result.after,result.before);
    await page.locator('#huntLootDialog button').click();
  });
  await check('No hay excepciones JavaScript', async () => assert.deepEqual(errors, []));
 } catch (error) {
  checks.push({ name: 'Infraestructura / ejecución', status: 'FAIL', error: String(error) });
  console.error(error);
 } finally {
  if(page) { try { await page.screenshot({ path: path.join(dir,'estado-final.png'), fullPage: true }); } catch {} }
  if(browser) await browser.close();
  const summary = { date: new Date().toISOString(), device, url, checks, errors, passed: checks.filter(x=>x.status==='PASS').length, failed: checks.filter(x=>x.status==='FAIL').length };
  fs.writeFileSync(path.join(dir,'resultado.json'),JSON.stringify(summary,null,2));
  console.log(JSON.stringify({ device, passed: summary.passed, failed: summary.failed }));
  if(summary.failed) process.exitCode = 1;
 }
})();
