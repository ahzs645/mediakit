import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import sharp from 'sharp';
const endpoint='**/wp-json/unbc-events/v1/events/**';
function fixture() {
  const events=[];const metadata: Record<string,unknown>={};
  for(let day=19;day<=25;day++)for(let i=0;i<5;i++){
    const id=`${day}-${i}`;events.push({id,title:`Campus event ${day}.${i+1}`,description:'Come meet your campus community. Snacks and conversation included.',startDate:`2026-10-${day}T${17+i}:00:00Z`,endDate:`2026-10-${day}T${18+i}:00:00Z`,category:'unbc',status:'scheduled'});metadata[id]={location:'Student centre',categories:[{name:i%2?'Community':'UNBC'}],permalink:`https://overtheedge.unbc.ca/event/${id}/`,website:`https://${i%2?'tourismpg.com':'www.unbc.ca'}/events/${id}`};
  }
  return {events,eventMetadata:metadata,pages:1,pagination:{hasMore:false}};
}
async function setup(page:Page) {
  await page.clock.setFixedTime(new Date('2026-10-22T20:00:00Z'));
  await page.route(endpoint,route=>route.fulfill({json:fixture()}));
  await page.goto('/');
  await expect(page.getByText('Connected to live calendar')).toBeVisible();
  await expect(page.locator('.schedule-image')).toBeAttached();
}
async function ready(page:Page){await expect(page.locator('.artboard')).not.toHaveClass(/is-rendering/);await expect(page.locator('.preview-error')).toHaveCount(0);}
async function pick(page:Page){await page.getByRole('button',{name:'Add suggestions'}).click();await expect(page.locator('.export-main')).toBeEnabled();await ready(page);}

test('select, edit, simplify, refresh, and restore a saved project',async({page})=>{
  await setup(page);await pick(page);await expect(page.locator('.selected-filter')).toContainText('5');
  await page.getByRole('button',{name:'Edit Campus event 19.1',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByRole('textbox',{name:'Event title',exact:true}).fill('Coffee with campus');
  await dialog.getByRole('button',{name:'Simplify description'}).click();await expect(dialog.getByLabel('Description',{exact:true})).toHaveValue('Come meet your campus community.');
  await dialog.getByRole('button',{name:'Save edits'}).click();await expect(page.locator('.event-card').filter({hasText:'Coffee with campus'})).toBeVisible();
  await page.getByRole('button',{name:'Refresh calendar'}).click();await expect(page.getByText('Connected to live calendar')).toBeVisible();await expect(page.getByRole('heading',{name:'Coffee with campus'})).toBeVisible();
  await page.waitForTimeout(400);await page.reload();await expect(page.getByRole('heading',{name:'Coffee with campus'})).toBeVisible();
  const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Save project'}).click();const file=await dl;const path=await file.path();const saved=JSON.parse(await fs.readFile(path!,'utf8'));expect(saved.edits['ote:19-0'].title).toBe('Coffee with campus');
  await page.getByRole('button',{name:'Clear',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('0');
  // Clearing is one tap, so it offers Undo; then clear again to test restoring from the backup.
  await page.getByRole('button',{name:'Undo',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('5');
  await page.getByRole('button',{name:'Clear',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('0');
  await page.getByLabel('Import project file').setInputFiles(path!);await expect(page.locator('.selected-filter')).toContainText('5');
});

test('exports full-resolution PNG, JPEG, portable SVG, and a ZIP with caption',async({page})=>{
  await setup(page);await pick(page);await page.getByRole('button',{name:'Sage palette',exact:true}).click();await ready(page);
  await page.getByRole('button',{name:'Export your design'}).click();
  for(const format of ['png','jpeg','svg']){
    await page.getByLabel('File format').selectOption(format);const next=page.waitForEvent('download');await page.getByRole('button',{name:'Download weekly slide 1',exact:true}).click();const dl=await next;const buffer=await fs.readFile((await dl.path())!);
    if(format==='svg'){expect(buffer.toString()).toContain('<path');expect(buffer.toString()).not.toContain('<text');expect(/__PAPER__|__ACCENT__|__INK__|\bd="[^"]*(?:NaN|Infinity)/.test(buffer.toString())).toBe(false);}
    const image=sharp(buffer);const meta=await image.metadata();expect(meta.width).toBe(1080);expect(meta.height).toBe(1350);
    const pixels=await image.removeAlpha().raw().toBuffer();for(const [i,value]of [227,239,207].entries())expect(Math.abs(pixels[i]-value)).toBeLessThan(15); // Edge watermark tints the paper; JPEG also introduces rounding.
  }
  await page.getByLabel('File format').selectOption('png');const next=page.waitForEvent('download');await page.getByRole('button',{name:'Download weekly slides + caption'}).click();const dl=await next;const zip=await JSZip.loadAsync(await fs.readFile((await dl.path())!));expect(Object.keys(zip.files)).toHaveLength(2);const text=await zip.file('caption.txt')!.async('string');expect(text).toContain('2026-10-19');expect(text).toContain('https://overtheedge.unbc.ca/event/19-0/');expect(text).toContain('America/Vancouver');
});

test('previews both outputs and downloads dated Story sets alongside the weekly schedule', async ({ page }, testInfo) => {
  await setup(page);
  await page.getByRole('checkbox', { name: 'Select Campus event 19.1', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select Campus event 19.2', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select Campus event 21.1', exact: true }).check();
  await page.getByRole('button', { name: 'Edit Campus event 19.1', exact: true }).click();
  await page.getByRole('textbox', { name: 'Event title', exact: true }).fill('Community Repair Café');
  await page.getByRole('textbox', { name: 'Description', exact: true }).fill('Bring a small item that needs fixing and learn to repair it with local volunteers. Tools and materials are provided.');
  await page.getByRole('button', { name: 'Save edits', exact: true }).click();
  await ready(page);
  await expect(page.locator('.preview-meta')).toContainText('1080 × 1350');

  await page.getByRole('button', { name: 'Daily Stories', exact: true }).click();
  await expect(page.locator('.preview-meta')).toContainText('1080 × 1920');
  await expect(page.locator('.slide-position')).toContainText('Cover · Slide 1 / 3');
  await page.getByRole('button', { name: 'Next slide', exact: true }).click();
  await expect(page.locator('.slide-position')).toContainText('Event · Slide 2 / 3');
  await expect.poll(() => page.locator('.schedule-image').evaluate((img: HTMLImageElement) => fetch(img.src).then(r => r.text()))).toContain('Community Repair Café');
  const dates = page.getByLabel('Daily Story date');
  await expect(dates.locator('option')).toHaveCount(5);
  await expect(dates.locator('option:not([disabled])')).toHaveCount(2);
  await expect(dates.locator('option[value="2026-10-20"]')).toContainText('no events selected');
  await dates.selectOption('2026-10-21');
  await expect(page.locator('.slide-position')).toContainText('Cover · Slide 1 / 2');
  await page.getByRole('button', { name: 'Export your design', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('5 daily Story slides across 2 dates');
  const next = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download everything as ZIP', exact: true }).click();
  const archive = await next;
  expect(archive.suggestedFilename()).toBe('ote-media-package-2026-10-19.zip');
  const zip = await JSZip.loadAsync(await fs.readFile((await archive.path())!));
  const weeklyName = Object.keys(zip.files).find(name => name.startsWith('weekly/') && name.endsWith('.png'))!;
  const weekly = await zip.file(weeklyName)!.async('nodebuffer');
  const cover = await zip.file('daily/2026-10-19/01-cover.png')!.async('nodebuffer');
  const event = await zip.file('daily/2026-10-19/02-event.png')!.async('nodebuffer');
  expect(await sharp(weekly).metadata()).toMatchObject({ width: 1080, height: 1350 });
  expect(await sharp(cover).metadata()).toMatchObject({ width: 1080, height: 1920 });
  expect(await sharp(event).metadata()).toMatchObject({ width: 1080, height: 1920 });
  expect(zip.file('daily/2026-10-19/03-event.png')).toBeTruthy();
  expect(zip.file('daily/2026-10-21/02-event.png')).toBeTruthy();
  expect(zip.file('daily/2026-10-20/01-cover.png')).toBeNull();
  const weeklyCaption = await zip.file('weekly/caption.txt')!.async('string');
  const mondayCaption = await zip.file('daily/2026-10-19/caption.txt')!.async('string');
  expect(weeklyCaption).toContain('Campus event 21.1');
  expect(mondayCaption).toContain('Community Repair Café');
  expect(mondayCaption).toContain('/event/19-0/');
  expect(mondayCaption).not.toContain('Campus event 21.1');
  await fs.writeFile(testInfo.outputPath('weekly.png'), weekly);
  await fs.writeFile(testInfo.outputPath('daily-cover.png'), cover);
  await fs.writeFile(testInfo.outputPath('daily-event.png'), event);
});

test('busy days automatically paginate without dropping events',async({page})=>{
  await setup(page);await page.getByLabel('Search events').fill('Campus event 19.');const choices=page.getByRole('checkbox',{name:/Select Campus event 19\./});for(let i=0;i<await choices.count();i++)await choices.nth(i).check();await ready(page);
  await expect(page.locator('.pagination-note')).toContainText('5 events selected');await expect(page.locator('.selected-filter')).toContainText('5');
  const source=await page.locator('.schedule-image').evaluate(async(img:HTMLImageElement)=>fetch(img.src).then(r=>r.text()));expect(source).toContain('slide 1');await page.getByRole('button',{name:'Next slide',exact:true}).click();await expect(page.locator('.schedule-image')).toHaveAttribute('alt',/slide 2/);
  await page.getByRole('button',{name:'Try the compact weekly list',exact:true}).click();await ready(page);await expect(page.locator('.selected-filter')).toContainText('5');const compact=await page.locator('.schedule-image').evaluate(async(img:HTMLImageElement)=>fetch(img.src).then(r=>r.text()));expect(compact.match(/data-event-id=/g)).toHaveLength(5);
});

test('long edits block export until corrected, cancelled events cannot be selected',async({page})=>{
  await setup(page);await pick(page);await page.getByRole('button',{name:'Edit Campus event 19.1',exact:true}).click();await page.getByRole('dialog').getByRole('textbox',{name:'Event title',exact:true}).fill('A very long title with many details '.repeat(10));await page.getByRole('button',{name:'Save edits'}).click();await expect(page.locator('.layout-warnings')).toContainText('too long');await expect(page.getByRole('button',{name:'Export your design'})).toBeDisabled();
  await page.getByRole('button',{name:'Edit Campus event 19.1',exact:true}).click();await page.getByRole('button',{name:'Restore original'}).click();await expect(page.getByRole('button',{name:'Export your design'})).toBeEnabled();
});

test('weekend, story, original, custom colours, and manual events work',async({page})=>{
  await setup(page);await page.getByRole('button',{name:'Weekend',exact:true}).click();await expect(page.getByRole('heading',{name:'Campus event 24.1'})).toBeVisible();await expect(page.getByRole('heading',{name:'Campus event 19.1'})).toHaveCount(0);await pick(page);await expect(page.locator('.selected-filter')).toContainText('2');
  await page.getByRole('button',{name:'Story 9:16'}).click();await ready(page);await expect(page.locator('.preview-meta')).toContainText('1080 × 1920');
  await page.getByRole('button',{name:'Original Artwork'}).click();await ready(page);await expect(page.locator('.preview-meta')).toContainText('964 × 1302');
  await page.getByRole('button',{name:'Custom palette',exact:true}).click();await page.getByLabel('Custom paper color').fill('#faeada');await ready(page);
  await page.getByRole('button',{name:'Add a custom event'}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('textbox',{name:'Event title',exact:true}).fill('My campus event');await dialog.getByLabel('Start date').fill('2026-10-24');await dialog.getByLabel('End date').fill('2026-10-25');await dialog.getByLabel('All-day event').check();await dialog.getByRole('button',{name:'Add to design'}).click();await expect(page.getByRole('heading',{name:'My campus event'})).toHaveCount(2);
});

test('month/year changes, connection failure, and offline saved edits',async({page})=>{
  await setup(page);await pick(page);await page.getByLabel('Week starting').fill('2026-12-28');await expect(page.locator('.date-picker')).toContainText('2027');await ready(page);
  const svg=await page.locator('.schedule-image').evaluate(async(img:HTMLImageElement)=>fetch(img.src).then(r=>r.text()));expect(svg).toContain('2026-12-28');
  await page.getByLabel('Week starting').fill('2026-10-19');await expect(page.getByText('Connected to live calendar')).toBeVisible();await pick(page);await page.waitForTimeout(400);await page.route(endpoint,route=>route.abort('failed'));await page.getByRole('button',{name:'Refresh calendar'}).click();await expect(page.getByRole('alert')).toContainText('saved work');await expect(page.locator('.selected-filter')).toContainText('10');await expect(page.getByRole('button',{name:'Export your design'})).toBeEnabled();
});

test('mobile layout has no horizontal overflow and supports the complete flow',async({page})=>{
  await page.setViewportSize({width:390,height:844});await setup(page);await pick(page);await page.getByRole('tab',{name:'Preview',exact:true}).click();await expect(page.locator('.schedule-image')).toBeVisible();await expect(page.getByRole('button',{name:'Choose events'})).toHaveCount(0);
  await page.screenshot({path:'docs/media-studio-mobile.png',fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.getByRole('tab',{name:'Design',exact:true}).click();await page.getByRole('button',{name:'Story 9:16'}).click();await page.getByRole('tab',{name:'Export',exact:true}).click();await expect(page.getByRole('button',{name:'Download weekly slides + caption'})).toBeEnabled();await page.screenshot({path:'test-results/mobile.png',fullPage:true});
});

test('live UNBC API loads every page through actual browser CORS and exports',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const pages:number[]=[];page.on('response',async response=>{if(response.url().includes('/wp-json/unbc-events/v1/events/')){const data=await response.json().catch(()=>null);if(data?.pagination?.currentPage)pages.push(data.pagination.currentPage);}});
  await page.clock.setFixedTime(new Date('2026-10-22T20:00:00Z'));await page.goto('/');await expect(page.getByText('Connected to live calendar')).toBeVisible({timeout:50000});expect(pages).toContain(2);expect(await page.locator('.event-card').count()).toBeGreaterThan(50);await pick(page);
  await page.getByRole('button',{name:'Export your design'}).click();const next=page.waitForEvent('download');await page.getByRole('button',{name:'Download weekly slide 1',exact:true}).click();const dl=await next;const buffer=await fs.readFile((await dl.path())!);expect((await sharp(buffer).metadata()).width).toBe(1080);expect(errors).toEqual([]);await page.getByRole('button',{name:'Close dialog'}).click();await page.screenshot({path:'test-results/live-studio.png',fullPage:true});
});

test('date selection, sources, labels, field switches, and capacity reflow stay in sync',async({page})=>{
  await setup(page);await page.getByLabel('Event source',{exact:true}).selectOption('tourismpg.com');await expect(page.locator('.event-card')).toHaveCount(10);
  await page.getByLabel('Event source',{exact:true}).selectOption('All');await page.getByLabel('Event category',{exact:true}).selectOption('UNBC');await expect(page.locator('.event-card')).toHaveCount(15);await page.getByLabel('Event category',{exact:true}).selectOption('All');
  await page.getByRole('button',{name:'Add suggestion 2026-10-21',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('1');
  await page.getByLabel('Include 2026-10-20',{exact:true}).uncheck();await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(4);
  await page.getByRole('button',{name:'Show 2026-10-21',exact:true}).click();await expect(page.locator('.event-card')).toHaveCount(5);
  await page.getByRole('button',{name:'Edit Campus event 21.1',exact:true}).click();await page.getByLabel('Show event location',{exact:true}).uncheck();await page.getByLabel('Show event time',{exact:true}).uncheck();await page.getByLabel('Show event description',{exact:true}).uncheck();await page.getByRole('button',{name:'Save edits',exact:true}).click();await ready(page);await expect(page.getByRole('button',{name:'Export your design'})).toBeEnabled();
  await page.getByLabel('Skip empty dates',{exact:true}).check();await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(1);
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('ote-media-studio-v1')||'{}'));expect(stored.version).toBe(1);
});

test('cancelled events are disabled, but a newly cancelled selection can be removed',async({page})=>{
  await setup(page);await pick(page);await page.route(endpoint,route=>{const data=fixture();data.events[0].status='cancelled';return route.fulfill({json:data});});await page.getByRole('button',{name:'Refresh calendar'}).click();await expect(page.locator('.layout-warnings')).toContainText('cancelled');const checkbox=page.getByRole('checkbox',{name:'Select Campus event 19.1',exact:true});await expect(checkbox).toBeEnabled();await checkbox.uncheck();await expect(checkbox).toBeDisabled();await expect(page.locator('.layout-warnings')).toHaveCount(0);
});

test('preview keeps its export ratio at desktop, narrow, and mobile widths',async({page})=>{
  await setup(page);
  for(const width of [1440,1024,390]){
    await page.setViewportSize({width,height:844});
    if(width===390)await page.getByRole('tab',{name:'Preview',exact:true}).click();
    for(const [format,ratio]of [['portrait',1080/1350],['story',1080/1920],['original',964/1302]] as const){
      // Change format through the app, including the separate mobile Design tab.
      if(width===390)await page.getByRole('tab',{name:'Design',exact:true}).click();
      await page.getByRole('button',{name:format==='portrait'?'Post 4:5':format==='story'?'Story 9:16':'Original Artwork',exact:true}).click();
      if(width===390)await page.getByRole('tab',{name:'Preview',exact:true}).click();
      await ready(page);
      const rect=await page.locator('.artboard').boundingBox();expect(rect!.width/rect!.height).toBeCloseTo(ratio,2);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
  }
});

test('browser PNGs retain watermark edges, paper texture, and margins in every colour and layout',async({page})=>{
  await setup(page);
  const checks=await page.evaluate(async()=>{
    const {newProject}=await import('/src/storage.ts');const{renderProject,rasterize}=await import('/src/render.ts');
    const{PALETTES}=await import('/src/types.ts');const checks=[];
    for(const format of ['portrait','story','original'] as const)for(const layout of ['weekly','weekend'] as const)for(const palette of ['cream','sage','forest']){
      const result=await renderProject({...newProject(),week:'2026-10-19',format,layout,palette});const p=result.pages[0];
      const bitmap=await createImageBitmap(await rasterize(p));const canvas=document.createElement('canvas');canvas.width=p.width;canvas.height=p.height;const ctx=canvas.getContext('2d')!;ctx.drawImage(bitmap,0,0);bitmap.close();
      const pixels=ctx.getImageData(0,0,p.width,p.height).data;const paper=[1,3,5].map(i=>parseInt(PALETTES[palette].paper.slice(i,i+2),16));
      const w=p.width,h=p.height;const bands=[{x:0,y:0,w,h:Math.floor(h*.02)},{x:0,y:Math.ceil(h*.98),w,h:Math.floor(h*.02)},{x:0,y:0,w:Math.floor(w*.015),h},{x:Math.ceil(w*.985),y:0,w:Math.floor(w*.015),h}];
      const edges=bands.map(b=>{let count=0;for(let y=b.y;y<b.y+b.h;y++)for(let x=b.x;x<b.x+b.w;x++){const i=(y*w+x)*4;if(paper.some((c,j)=>Math.abs(pixels[i+j]-c)>2))count++;}return count/(b.w*b.h);});
      const div=document.createElement('div');div.style.cssText='position:fixed;left:-10000px';div.innerHTML=p.svg;document.body.append(div);
      const svg=div.querySelector('svg')!;const vb=svg.viewBox.baseVal;const badge=div.querySelector('[data-day-badge]') as SVGGraphicsElement;const bounds=badge.getBBox();const matrix=badge.getCTM()!;
      const point=new DOMPoint(bounds.x+bounds.width*.45,bounds.y+bounds.height*.15).matrixTransform(matrix);
      const patch=ctx.getImageData(Math.round(point.x),Math.round(point.y),Math.round(w*.015),Math.round(h*.01)).data;
      // This patch is inside the badge, above its lettering: variation is paper texture.
      let min=255,max=0;for(let i=0;i<patch.length;i+=4){min=Math.min(min,patch[i+1]);max=Math.max(max,patch[i+1]);}
      const last=div.querySelector('[data-day]:last-of-type') || [...div.querySelectorAll('[data-day]')].at(-1)!;
      const bottom=Number(last.getAttribute('y'))+Number(last.getAttribute('height'));
      checks.push({format,layout,palette,edges,texture:max-min,bottomMargin:(vb.height-bottom)/vb.height});div.remove();
    }
    return checks;
  });
  for(const check of checks){for(const edge of check.edges)expect(edge,JSON.stringify(check)).toBeGreaterThan(.01);expect(check.texture,JSON.stringify(check)).toBeGreaterThan(4);expect(check.bottomMargin).toBeCloseTo(.04,4);}
});

test('spacing controls save and local fonts stay out of project backups',async({page})=>{
  await setup(page);await pick(page);
  // Spacing is an advanced section, collapsed until opened.
  await expect(page.getByRole('slider',{name:'Heading position',exact:true})).toBeHidden();await page.getByText('Spacing & date badges',{exact:true}).click();
  await page.getByRole('slider',{name:'Heading position',exact:true}).press('Home');
  await page.getByRole('slider',{name:'Month badge position',exact:true}).press('End');
  await page.getByRole('slider',{name:'Day badge height',exact:true}).press('End');await ready(page);
  await expect(page.locator('.layout-controls')).toContainText('150%');
  // A locally bundled OFL font tests the upload path without redistributing Salted.
  await page.getByLabel('Local display font',{exact:true}).setInputFiles('node_modules/@fontsource/kalam/files/kalam-latin-700-normal.woff');
  await expect(page.locator('.local-font-control')).toContainText('Kalam');
  await page.getByLabel('Week starting').fill('2026-11-02');await ready(page);
  await page.waitForTimeout(400);await page.reload();await expect(page.locator('.local-font-control')).toContainText('Kalam');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Save project',exact:true}).click();const saved=JSON.parse(await fs.readFile((await(await download).path())!,'utf8'));
  expect(saved).toMatchObject({headingOffset:-2,stampOffset:1,badgeHeight:1.5});expect(saved).not.toHaveProperty('dateFont');expect(JSON.stringify(saved)).not.toContain('base64');
  await page.getByRole('button',{name:'Remove font',exact:true}).click();await expect(page.locator('.local-font-control')).toContainText('Original lettering');
  await page.getByText('Spacing & date badges',{exact:true}).click();
  await page.getByRole('button',{name:'Reset spacing',exact:true}).click();await expect(page.getByRole('slider',{name:'Day badge height',exact:true})).toHaveValue('1.2');
});

test('date chips browse without changing selections or design dates; multiple events stay selected',async({page})=>{
  await setup(page);
  await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();
  await expect(page.locator('.day-group')).toHaveCount(1);await expect(page.locator('.event-card')).toHaveCount(5);
  await expect(page.getByRole('button',{name:'Show 2026-10-19',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('checkbox',{name:'Select Campus event 19.1',exact:true}).check();await page.getByRole('checkbox',{name:'Select Campus event 19.2',exact:true}).check();
  await page.getByRole('button',{name:'Show 2026-10-20',exact:true}).click();await page.getByRole('checkbox',{name:'Select Campus event 20.1',exact:true}).check();
  await expect(page.locator('.selected-filter')).toContainText('3');await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(5);
  await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Select Campus event 19.1',exact:true})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Select Campus event 19.2',exact:true})).toBeChecked();
  await page.getByRole('button',{name:'Add suggestion 2026-10-19',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('4');
  await page.getByRole('button',{name:'Add suggestion 2026-10-19',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('5');
  await page.getByRole('button',{name:'Add suggestions',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('6');await expect(page.getByRole('checkbox',{name:'Select Campus event 19.1',exact:true})).toBeChecked();
  await page.getByRole('button',{name:'Show 2026-10-20',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Select Campus event 20.1',exact:true})).toBeChecked();
  await page.getByLabel('Include 2026-10-20',{exact:true}).uncheck();await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(4);
  await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();await page.getByRole('button',{name:'Show 2026-10-20',exact:true}).click();await expect(page.getByLabel('Include 2026-10-20',{exact:true})).not.toBeChecked();
  await page.getByLabel('Include 2026-10-20',{exact:true}).check();await expect(page.locator('.selected-filter')).toContainText('6');
});

test('Select all respects source filters, selected-only is explicit, and suggestions keep other dates',async({page})=>{
  await setup(page);await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();await page.getByLabel('Event source',{exact:true}).selectOption('tourismpg.com');
  await page.getByRole('button',{name:'Select all 2026-10-19',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('2');
  await page.getByRole('button',{name:'Show 2026-10-20',exact:true}).click();await page.getByRole('button',{name:'Add suggestions',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('3');
  await page.getByLabel('Event source',{exact:true}).selectOption('All');await page.locator('.selected-filter').click();await expect(page.getByRole('button',{name:'Show all events',exact:true})).toBeVisible();await expect(page.locator('.event-card')).toHaveCount(1);
  await page.getByRole('button',{name:'Show all events',exact:true}).click();await expect(page.locator('.event-card')).toHaveCount(5);await expect(page.locator('.selected-filter')).toContainText('3');
  await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Select Campus event 19.2',exact:true})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Select Campus event 19.4',exact:true})).toBeChecked();
});

test('weekly list selects multiple events per day, exports seven days, and restores its mode',async({page})=>{
  await setup(page);await page.getByRole('button',{name:'Weekly list',exact:false}).click();await ready(page);
  await expect(page.getByRole('button',{name:'Full week',exact:true})).toBeVisible();await expect(page.locator('.date-picker')).toContainText('Oct 19 – 25');await expect(page.locator('.capacity-row')).toHaveCount(7);
  await page.getByRole('button',{name:'Add suggestions',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('7');await page.getByRole('button',{name:'Add suggestions',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('14');await ready(page);
  const svg=await page.locator('.schedule-image').evaluate(async(img:HTMLImageElement)=>fetch(img.src).then(r=>r.text()));expect(svg.match(/data-event-id=/g)).toHaveLength(14);expect(svg).toContain('data-day="2026-10-25"');expect(svg).not.toContain('<text');await expect(page.locator('.preview-meta')).toContainText('1 slide');
  await page.getByRole('button',{name:'Export your design',exact:true}).click();const next=page.waitForEvent('download');await page.getByRole('button',{name:'Download weekly slides + caption'}).click();const dl=await next;const zip=await JSZip.loadAsync(await fs.readFile((await dl.path())!));const png=Object.keys(zip.files).find(name=>name.endsWith('.png'))!;const pngBytes=await zip.file(png)!.async('nodebuffer');expect(await sharp(pngBytes).metadata()).toMatchObject({width:1080,height:1920});await fs.writeFile('docs/weekly-list-example.png',pngBytes);expect(await zip.file('caption.txt')!.async('string')).toContain('2026-10-25');
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.waitForTimeout(400);await page.reload();await ready(page);await expect(page.locator('.selected-filter')).toContainText('14');await expect(page.getByRole('button',{name:'Full week',exact:true})).toBeVisible();
  await page.screenshot({path:'docs/weekly-list-studio.png',fullPage:true});
  await page.getByRole('button',{name:'Weekdays',exact:true}).click();await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(5);await page.getByRole('button',{name:'Weekend',exact:true}).click();await ready(page);await expect(page.locator('.capacity-row')).toHaveCount(2);
  await page.getByRole('button',{name:'Original cards',exact:false}).click();await ready(page);await expect(page.getByRole('button',{name:'Full week',exact:true})).toHaveCount(0);
});

test('mobile date browsing and weekly list mode preserve multi-event selections',async({page})=>{
  await page.setViewportSize({width:390,height:844});await setup(page);await page.getByRole('button',{name:'Show 2026-10-19',exact:true}).click();await page.getByRole('checkbox',{name:'Select Campus event 19.1',exact:true}).check();await page.getByRole('checkbox',{name:'Select Campus event 19.2',exact:true}).check();
  await page.getByRole('tab',{name:'Design',exact:true}).click();await page.getByRole('button',{name:'Weekly list',exact:false}).click();await ready(page);await page.getByRole('tab',{name:'Events',exact:true}).click();await page.getByRole('button',{name:'Show 2026-10-25',exact:true}).click();await page.getByRole('button',{name:'Select all 2026-10-25',exact:true}).click();await expect(page.locator('.selected-filter')).toContainText('7');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('tab',{name:'Preview',exact:true}).click();await ready(page);await expect(page.locator('.schedule-image')).toHaveAttribute('alt',/Full week/);await page.screenshot({path:'test-results/mobile-weekly-list.png',fullPage:true});
});

test('edits an event date and time and moves it to the new day',async({page})=>{
  await setup(page);await pick(page);
  await page.getByRole('button',{name:'Edit Campus event 19.1',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Start date').fill('2026-10-21');await expect(dialog.getByLabel('End date')).toHaveValue('2026-10-21');
  await dialog.getByLabel('Starts').fill('15:00');await dialog.getByLabel('Ends').fill('16:30');
  await dialog.getByRole('button',{name:'Save edits'}).click();await expect(page.getByText('Event updated in your design.')).toBeVisible();
  const card=page.locator('.event-card').filter({hasText:'Campus event 19.1'});
  await expect(card).toContainText('3pm–4:30pm');await expect(card.locator('input[type=checkbox]')).toBeChecked();
  await expect(page.locator('.day-group').filter({has:card})).toContainText('Wed');
  await ready(page);
  await page.getByRole('button',{name:'Edit Campus event 19.1',exact:true}).click();
  await dialog.getByLabel('Start date').fill('2026-10-29');await dialog.getByRole('button',{name:'Save edits'}).click();
  await expect(page.getByText(/Event moved to .*Oct 29.*Change the week/)).toBeVisible();await expect(card).toHaveCount(0);
});
