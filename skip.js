(() => {
  'use strict';
  const label = /^(?:跳[过過](?:[广廣]告)?|略過(?:廣告)?|skip(?: ads?)?|광고 ?건너뛰기|건너뛰기|(?:広告を)?スキップ)$/i;
  const adClass = '.ad-showing,.ad-interrupting';
  const area = '.ytp-ad-module,.video-ads,.ytp-ad-skip-button-container,.ytp-ad-player-overlay,.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern,[id^="skip-button:"]';
  const visible = el => !!el && el.isConnected && el.offsetWidth>0 && el.offsetHeight>0 &&
    el.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const token = s => (s || '').replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\s+/g,' ').trim();
  const watch = () => location.pathname==='/watch' ? new URLSearchParams(location.search).get('v') : null;
  const hasAd = player => player?.isConnected && player.matches(adClass);
  function eligible(b) {
    if(!b.closest(area) || b.matches(':disabled') || b.closest('a,[hidden],[inert],[aria-disabled="true"]')) return false;
    const text=token(b.innerText);
    if (!(label.test(text) || (!text && [b.getAttribute('aria-label'),b.title].some(t=>label.test(token(t)))))) return false;
    return visible(b) && getComputedStyle(b).pointerEvents!=='none';
  }
  function point(b) {
    const r=b.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    if (r.width<12 || r.height<10 || x<1 || x>=innerWidth || y<1 || y>=innerHeight ||
        !b.contains(document.elementFromPoint(x,y))) return null;
    return {x,y};
  }
  function media(player,allowPaused=false) {
    const videos=[...player.querySelectorAll('video')].filter(v=>visible(v)&&(allowPaused||!v.paused)&&!v.ended&&v.readyState>=1);
    return videos.length===1 ? videos[0] : null;
  }
  const changedMedia=(video,previous)=>video.currentSrc!==previous.src || video.currentTime+2<previous.start;
  const editing=el=>el?.isContentEditable || el?.matches('textarea,input,select,iframe,[role="textbox"]');
  let notice,removeTimer;
  function report(msg) {
    const videoId=watch();
    if (chrome.runtime?.id && videoId) chrome.runtime.sendMessage({kind:'result',videoId,text:msg}).catch(()=>{});
    if (document.hidden || !document.hasFocus()) return;
    if (!notice?.isConnected) {
      notice=document.createElement('div');
      notice.style.cssText='position:fixed;bottom:18px;left:18px;z-index:2147483647;background:#181818e6;color:#fff;padding:8px 12px;border-radius:8px;font:14px sans-serif;pointer-events:none';
      document.body.append(notice);
    }
    notice.textContent='YouTubeSkip · '+msg;
    clearTimeout(removeTimer);
    removeTimer=setTimeout(()=>notice.remove(),7000);
  }

  let last=null, pending=null, serial=0, observed=null;
  // A watch URL can change during the countdown, before the first click.
  // Keep the original ID with this media, separate from live playback timing.
  function observeAd(player,videoId,video) {
    if(observed?.player!==player) observed=null;
    if(video?.currentSrc) {
      if(observed && !changedMedia(video,observed)) videoId=observed.videoId;
      observed={player,videoId,src:video.currentSrc,start:video.currentTime};
    }
    return observed;
  }
  function checkNavigation() {
    const videoId=watch();
    // Remember a departure even if the URL changes back before the reply.
    if(last && last.videoId!==videoId) last.cancelled=true;
    if(!videoId && !hasAd(observed?.player || last?.player)) last=observed=null;
    return videoId;
  }
  document.addEventListener('click',e=>{
    if(!e.isTrusted || !chrome.runtime?.id) return;
    const path=e.composedPath();
    // A real click can arrive while the worker is still attaching or measuring.
    if(last && path.includes(last.player)) last.cancelled=true;
    // A user may click between the countdown and the first eligible poll.
    // Reuse the same ad identity checks without dispatching or reporting a skip.
    const videoId=watch();
    if(!videoId) return;
    const player=document.getElementById('movie_player');
    if(!hasAd(player) || !path.includes(player)) return;
    const b=[...player.querySelectorAll('button,[role="button"]')].find(el=>path.includes(el) && eligible(el));
    if(!b) return;
    // A pause must not erase the ad identity or move it to the next watch ID.
    const video=media(player) || media(player,true);
    const ad=observeAd(player,videoId,video);
    last={player,videoId,ad,cancelled:true};
  },true);
  // Revalidate against the same content-script instance and exact same button.
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if (sender.id!==chrome.runtime.id || msg?.kind!=='measure') return;
    const job=pending;
    if (!job || job.number!==msg.job || !checkNavigation() || job.cancelled || job.url!==location.href ||
        !hasAd(job.player) || !job.player.contains(job.b) || !eligible(job.b) ||
        performance.now()-job.created>2400 || (job.video && (job.video.currentSrc!==job.src || job.video.paused || job.video.ended || !job.video.isConnected)) ||
        (document.hidden && (!job.video || media(job.player)!==job.video))) {
      reply(null); return;
    }
    if(msg.arm) {
      const old=document.activeElement;
      if(!job.b.matches('button') || !job.video || editing(old)) {reply(null);return;}
      job.old=old;
      job.b.focus({preventScroll:true});
      if(document.activeElement!==job.b || !eligible(job.b)) {reply(null);return;}
      const coords=point(job.b);
      reply(coords?{...coords,armed:true}:null);
    } else reply(point(job.b));
  });

  function check() {
    const videoId=checkNavigation();
    if (!chrome.runtime?.id || !videoId || pending) return;
    const player=document.getElementById('movie_player');
    if(!hasAd(player)) { last=observed=null; return; }
    const video=media(player);
    const ad=observeAd(player,videoId,video || media(player,true));
    // The first readable source after a click is a baseline, not a new ad.
    if(last?.player===player && !last.ad) last.ad=ad;
    const b=[...player.querySelectorAll('button,[role="button"]')].find(eligible);
    if(!b) {if(last) last.gone=true; return;}
    // Don't consume this ad's opportunity until it can actually be armed.
    if(!video || !b.matches('button') || editing(document.activeElement) || !point(b)) return;
    let retry=false;
    if(last && last.player===player) {
      // The URL can switch before the old ad and its button disappear.
      const newAd=last.ad && (last.gone || last.ad.videoId!==videoId) &&
        video?.currentSrc && changedMedia(video,last.ad);
      if(!newAd) {
        // Retry once only when the worker knows it sent no input. Unknown
        // delivery, a user click, or a changed media source must not repeat.
        if(last.cancelled || !last.retryAt || performance.now()<last.retryAt || !video ||
            video!==last.video || changedMedia(video,last)) return;
        retry=true;
      }
    }
    if(video && Number.isFinite(video.duration) && video.duration-video.currentTime<0.9) return;
    const job={number:++serial,b,player,video,videoId,ad,retry,src:video?.currentSrc,start:video?.currentTime,
      length:video?.duration,url:location.href,created:performance.now()};
    last=pending=job;
    run(job).catch(()=>{
      if(chrome.runtime?.id && location.href===job.url) report('未收到点击服务回复，未重复点击');
    }).finally(()=>{pending=null;});
  }

  async function run(job) {
    const {b,player,length,start,url}=job;
    let received=false;
    // A trusted pointer click can be the user's, even while the worker is
    // sending input. Only count a button activation following guarded Enter.
    function witness(e) {
      if(job.key && !job.cancelled && e.isTrusted && e.detail===0 && e.composedPath().includes(b)) received=true;
    }
    function guard(e) {
      if(!job.old || !e.isTrusted || e.key!=='Enter') return;
      // The last measurement may have crossed a manual click in transit.
      if(e.type==='keyup') {
        // The page can focus a field or remove the button during activation.
        if(!job.key || e.target!==b) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if(!job.cancelled && e.target===b && document.activeElement===b &&
          url===location.href && hasAd(player) && player.contains(b) && eligible(b) &&
          media(player)===job.video && !changedMedia(job.video,job) && point(b)) {
        job.key=true;
      } else {
        job.cancelled=true;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    window.addEventListener('keydown',guard,true);
    window.addEventListener('keypress',guard,true);
    window.addEventListener('keyup',guard,true);
    window.addEventListener('click',witness,true);
    let result;
    try { result=await chrome.runtime.sendMessage({kind:'activate',videoId:job.videoId,job:job.number}); }
    finally {
      window.removeEventListener('click',witness,true);
      window.removeEventListener('keydown',guard,true);
      window.removeEventListener('keypress',guard,true);
      window.removeEventListener('keyup',guard,true);
      if(job.old && document.activeElement===b && job.old!==b) {
        if(job.old.isConnected && job.old!==document.body) job.old.focus({preventScroll:true});
        else b.blur();
      }
    }
    const {status,mode,at,stable}=result || {};
    // A playlist can update its URL during measurement. Discard the old
    // coordinates, but allow one fresh check on the same video and ad.
    if(checkNavigation()===job.videoId && result?.retryable===true &&
        (status==='changed' || status==='unavailable') &&
        !job.retry && !job.cancelled && !received && !job.key && job.video) {
      job.retryAt=performance.now()+750;
      return;
    }
    if(location.href!==url) return;
    const detail=[at,mode,result?.fromHome?'首页进入':null,stable?'焦点未变':null].filter(Boolean).join(' ');
    const log=msg=>report(detail?detail+' · '+msg:msg);
    if(status!=='sent'||!received) {
      log(status==='changed'?'按钮状态变化，已取消':status==='sent'?(job.key?'跳过键已送达，未确认点击':'未确认命中跳过按钮'):'未能连接点击服务');
      return;
    }
    const stamp=Number.isFinite(length)?Math.floor(start)+' / '+Math.floor(length)+' 秒':'未取得广告计时';
    let previous=null;
    for(let i=0;i<22;i++){
      await new Promise(resolve=>setTimeout(resolve,120));
      if (location.href!==url || !player.isConnected) return;
      const elapsed=(performance.now()-job.created)/1000;
      const current=media(player);
      if(!hasAd(player) && !visible(b) && current && length-start>elapsed+1) {
        if(previous && previous.node===current && current.currentTime>previous.time+0.03) {
          log('已自动跳过 · '+stamp+' · '+elapsed.toFixed(1)+' 秒内正片已播放 · 正片 '+Math.floor(current.duration)+' 秒');
          return;
        }
        previous={node:current,time:current.currentTime};
      } else previous=null;
      if(elapsed>5 || length-start<=elapsed+1) break;
    }
    log('已点「跳过」 · '+stamp+' · 未确认提前结束');
  }
  const timer=setInterval(()=>{if(!chrome.runtime?.id)clearInterval(timer);else check();},350);
  document.addEventListener('visibilitychange',check);
  // Use video progress in addition to the timer, which Chrome can throttle in the background.
  let previousCheck=0;
  document.addEventListener('timeupdate',e=>{
    if(document.hidden && e.target instanceof HTMLVideoElement && performance.now()-previousCheck>=300) {
      previousCheck=performance.now();
      check();
    }
  },true);
  check();
})();
