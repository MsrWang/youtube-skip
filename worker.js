'use strict';
const inFlight = new Set();
// YouTube may navigate without creating a new document. sender.url identifies
// the initial page. Prefer Chrome's current tab URL, including after leaving watch.
function sourcePage(sender, videoId) {
  if (sender.id!==chrome.runtime.id || !Number.isInteger(sender.tab?.id) ||
      sender.frameId!==0 || !sender.documentId || typeof videoId!=='string' || !videoId) return null;
  try {
    const initial=new URL(sender.url);
    const live=new URL(sender.tab.url ?? sender.url);
    if(!['https://www.youtube.com','https://youtube.com'].includes(initial.origin) ||
        initial.protocol!=='https:' || initial.username || initial.password ||
        (sender.origin && sender.origin!==initial.origin) ||
        live.origin!==initial.origin || live.username || live.password ||
        live.pathname!=='/watch' || live.searchParams.get('v')!==videoId) return null;
    return initial;
  } catch { return null; }
}
const sendToSource = (sender, job, arm=false) => chrome.tabs.sendMessage(sender.tab.id,
  {job,kind:'measure',arm},{documentId:sender.documentId});

// Only compare selected-tab ID and window flags, never read the other tab's contents.
async function state(sender) {
  const tab=await chrome.tabs.get(sender.tab.id);
  if(tab.discarded || tab.frozen || tab.windowId!==sender.tab.windowId) return null;
  const [win,selected]=await Promise.all([chrome.windows.get(tab.windowId),
    chrome.tabs.query({windowId:tab.windowId,active:true})]);
  if(selected.length!==1 || tab.active!==(selected[0].id===tab.id)) return null;
  return {selected:selected[0].id,focused:win.focused,state:win.state,
    mode:win.state==='minimized'?'最小化':!tab.active?'后台标签':win.focused?'前台':'后台窗口'};
}
const same=(a,b)=>!!a && !!b && a.selected===b.selected && a.focused===b.focused && a.state===b.state;
const stamp=()=>new Date().toTimeString().slice(0,8);

async function activate(sender,job) {
  const tabId=sender.tab.id;
  const ref={tabId};
  if(inFlight.has(tabId)) return {status:'busy'};
  inFlight.add(tabId);
  let attached=false;
  const result={status:'changed',retryable:true};
  try {
    // Never select, focus or restore any tab/window. Bind to the initiating document.
    const before=await state(sender);
    if(!before || !await sendToSource(sender,job)) return result;
    result.mode=before.mode;
    await chrome.debugger.attach(ref,'1.3');
    attached=true;
    const p=await sendToSource(sender,job);
    if(!p || !same(before,await state(sender))) return result;
    const viaButton=before.mode==='后台标签' || before.mode==='最小化';
    const q=await sendToSource(sender,job,viaButton);
    if(!q || ![q.x,q.y,p.x,p.y].every(Number.isFinite) || q.x<=0 || q.y<=0 ||
        Math.abs(p.x-q.x)>1 || Math.abs(p.y-q.y)>1) return result;
    const data={x:q.x,y:q.y,button:'left',clickCount:1};
    result.at=stamp();
    // In hidden tabs the compositor may not have a hit-test surface.
    // Activate the verified, focused HTML button, never an OS-level key.
    if (viaButton && !q.armed) return result;
    // A rejected dispatch may still have reached Chrome. Never retry it.
    result.retryable=false;
    if (viaButton) {
      const key={key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:36};
      await chrome.debugger.sendCommand(ref,'Input.dispatchKeyEvent',{...key,type:'keyDown',text:'\r'});
      await chrome.debugger.sendCommand(ref,'Input.dispatchKeyEvent',{...key,type:'keyUp'});
    } else {
      await chrome.debugger.sendCommand(ref,'Input.dispatchMouseEvent',{...data,type:'mousePressed',buttons:1});
      await chrome.debugger.sendCommand(ref,'Input.dispatchMouseEvent',{...data,type:'mouseReleased',buttons:0});
    }
    result.status='sent';
    result.stable=same(before,await state(sender));
  } catch (_) {
    if(result.status!=='sent') result.status=attached?'changed':'unavailable';
  } finally {
    if(attached) try {await chrome.debugger.detach(ref);} catch(_) { /* Closed or already detached. */ }
    inFlight.delete(tabId);
  }
  return result;
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  const initial=sourcePage(sender,msg?.videoId);
  if(!initial) return;
  if(msg?.kind==='result' && typeof msg.text==='string') {
    // The latest status only. No browsing history, disk storage or remote logging.
    chrome.action.setTitle({title:'YouTube 自动点跳过 · '+msg.text.slice(0,120)}).catch(()=>{});
    respond(true);
    return;
  }
  if(msg?.kind!=='activate' || !Number.isSafeInteger(msg.job)) return;
  activate(sender,msg.job).then(result=>respond({...result,fromHome:initial.pathname==='/'}),
    ()=>respond({status:'unavailable'}));
  return true;
});
