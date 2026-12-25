
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('fs');
const assert = require('node:assert/strict');
(async()=>{
  const fixture = JSON.parse(fs.readFileSync(process.env.ALGO_SMOKE_IDS || '/tmp/algotr-browser-ids.json','utf8'));
  const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    let posts=0;
    const served = new Set();
    await page.routeWebSocket('**/*', ws=>ws.close());
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(route.request().method()!=='GET'){posts++;return route.fulfill({status:403,body:'offline smoke block'});}
      if(u.origin!=='http://127.0.0.1:8099')return route.abort();
      if(u.pathname.startsWith('/ui/') || ['/systematic/readiness','/systematic/execution-trace','/health','/openapi.json'].includes(u.pathname) || u.pathname.endsWith('/trace'))return route.continue();
      return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Outside isolated offline smoke scope'})});
    });
    page.on('response',res=>{if(res.status()===200) served.add(new URL(res.url()).pathname);});
    await page.goto('http://127.0.0.1:8099/ui/command-center',{waitUntil:'domcontentloaded'});
    await page.getByText('Trading authorization: Not verified',{exact:true}).waitFor({timeout:30000});
    await page.getByText('Missing/stale: HLAL, SPUS',{exact:true}).waitFor({timeout:30000});
    await page.getByText(new RegExp('Decision '+fixture.arbiter_id+' ·')).click();
    await page.getByText(fixture.command_id,{exact:true}).waitFor({timeout:30000});
    assert(served.has('/systematic/readiness') && served.has('/systematic/execution-trace'));
    const response=await page.request.get('http://127.0.0.1:8099/intelligence/decisions/'+fixture.decision_id+'/trace');
    assert.equal(response.status(),200);
    const trace=await response.json();assert.equal(trace.commands[0].command.id,fixture.command_id);
    assert.equal(posts,0);
    console.log('PASS: Chromium rendered blocked readiness, exact arbitration command and linked advisory trace via real HTTP and PostgreSQL; no order submit requests.');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

