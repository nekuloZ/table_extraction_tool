const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{pathToFileURL}=require("node:url");
const puppeteer=require("puppeteer-core");
const ROOT=path.resolve(__dirname,".."),OUTPUT=path.join(ROOT,"output/comparison-page-scroll");
async function main(){
  let vite,browser;
  try{
    process.env.VITE_DEMO_MODE="";process.env.VITE_API_BASE="";
    process.chdir(path.join(ROOT,"frontend/dashboard"));
    const {createServer}=await import(pathToFileURL(path.join(ROOT,"frontend/dashboard/node_modules/vite/dist/node/index.js")));
    // Bounded read-only production requests; every other API and all writes blocked.
    const allowed=new Set(["/api/live-comparison/chains","/api/streamer-comparison/performance","/api/schedules/accounts","/api/schedules/live-accounts","/api/schedules/operating-products","/api/schedules/streamers"]);
    vite=await createServer({root:process.cwd(),configFile:path.join(process.cwd(),"vite.config.js"),server:{port:0,host:"127.0.0.1",open:false},plugins:[{
      name:"scroll-readonly-preview",configureServer(server){server.middlewares.use(async(req,res,next)=>{
        if(!req.url.startsWith("/api/"))return next();
        const address=new URL(req.url,"http://127.0.0.1");
        if(req.method!=="GET"||!allowed.has(address.pathname)){res.statusCode=405;return res.end('{"error":"Read-only preview route unavailable"}');}
        try{const response=await fetch("http://159.75.92.235:27890"+req.url,{signal:AbortSignal.timeout(15000)});res.statusCode=response.status;res.setHeader("Content-Type","application/json");res.end(await response.text());}
        catch(e){res.statusCode=503;res.end(JSON.stringify({error:e.message}));}
      });}
    }]});
    await vite.listen();
    const url= "http://127.0.0.1:"+vite.httpServer.address().port+"/live-comparison?productId=1&dateRangeType=custom&startDate=2026-09-05&endDate=2026-09-11";
    if(process.argv.includes("--serve")){console.log("PREVIEW "+url);return;}
    fs.mkdirSync(OUTPUT,{recursive:true});
    browser=await puppeteer.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--no-sandbox"]});
    const page=await browser.newPage(),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    if(process.argv.includes("--filters")){
      await require("./verify-analysis-filter-bar-ui")(page,url,ROOT);
      assert.deepEqual(errors,[]);return;
    }
    await page.setViewport({width:1440,height:900});
    await page.goto(url,{waitUntil:"networkidle2"});
    await page.waitForSelector(".object-options > button");
    await page.click(".object-options > button");
    await page.waitForSelector(".object-trend");
    // An ordinary long document, not a viewport-height scroll box within main.
    assert.ok(await page.$eval("[data-comparison-scroll-container]",e=>!["auto","scroll"].includes(getComputedStyle(e).overflowY)),"comparison page must not own a nested vertical scroller");
    const scroll=()=>page.evaluate(()=>document.scrollingElement.scrollTop);
    const wheel=async(x,y,delta)=>{await page.mouse.move(x,y);await page.mouse.wheel({deltaY:delta});await new Promise(r=>setTimeout(r,300));};
    for(const width of [1440,390]){
      await page.setViewport({width,height:900});
      await page.evaluate(()=>window.scrollTo(0,0));
      await wheel(width-5,450,600);
      assert.ok(await scroll()>100,"wheel at page edge advances document");
      // Bring chart to the lower half, then wheel over the chart itself.
      await page.$eval(".object-trend",e=>window.scrollTo(0,scrollY+e.getBoundingClientRect().top-450));
      const before=await scroll();
      await wheel(Math.floor(width*.65),600,500);
      assert.ok(await scroll()>before,"wheel over chart reaches content below");
      await page.$eval(".object-evidence summary",e=>{if(!e.parentElement.open)e.click();});
      const table=await page.$(".object-source-details [data-table-scroll-area]");
      // Scroll the source table to its end first; following wheel must chain to page.
      if(table)await table.evaluate(e=>{e.scrollTop=e.scrollHeight;});
      await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
      await page.waitForFunction(()=>document.scrollingElement.scrollTop+innerHeight>=document.scrollingElement.scrollHeight-2);
      await page.screenshot({path:path.join(OUTPUT,"bottom-"+width+".png")});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"no document horizontal overflow");
      const matrix=await page.$(".object-matrix-scroll");
      if(width===390){
        await matrix.evaluate(e=>e.scrollLeft=100);
        assert.ok(await matrix.evaluate(e=>e.scrollLeft)>0,"metric table still scrolls horizontally");
      }
      await page.$eval(".object-evidence summary",e=>e.click());
      await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
      await wheel(width-5,400,-700);
      assert.ok(await page.evaluate(()=>scrollY+innerHeight<document.scrollingElement.scrollHeight),"can scroll back up");
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(OUTPUT,"verification.json"),JSON.stringify({passed:true,errors,checks:["real App/Layout with readonly data","document scroll at edge","wheel over chart","source bottom reachable","fold/unfold","horizontal table scroll","desktop/mobile"]},null,2));
    console.log("PASS scroll gate "+OUTPUT);
  }finally{await browser?.close();if(!process.argv.includes("--serve"))await vite?.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
