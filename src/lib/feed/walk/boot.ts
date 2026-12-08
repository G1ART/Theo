import type { Locale } from "@/lib/i18n/locale";
import { walkDesktopSurface, WALK_DESKTOP_MIN_PX } from "./paging";
import type { WalkLane } from "./types";

export type FeedWalkBootPlan = { lane: WalkLane; sort: "latest" | "popular" } | null;

/**
 * Which walk the first HTML can start before React hydrates.
 * Mirrors `feedWalkLane`: visitors and the all tab are public.
 * Artworks / artists / exhibitions are not this walk.
 * `/` is the front door: For you when a session is stored, otherwise all.
 */
export const FEED_WALK_BOOT_PLAN_JS = `function theoFeedBootPlan(pathname,search,signedIn){
  if(pathname!=="/"&&pathname!=="/feed"&&pathname.indexOf("/feed/")!==0) return null;
  var params=new URLSearchParams(pathname==="/"?"":search);
  var tab=(params.get("tab")||"").trim().toLowerCase();
  var sort=params.get("sort")==="popular"?"popular":"latest";
  if(tab==="artworks"||tab==="artists"||tab==="exhibitions") return null;
  if(!signedIn) return {lane:"public",sort:pathname==="/"? "latest":sort};
  if(pathname==="/") return {lane:"personalized",sort:"latest"};
  if(tab==="all") return {lane:"public",sort:sort};
  if(tab==="following") return {lane:"following",sort:sort};
  return {lane:"personalized",sort:sort};
}`;

/** Same key the boot script stores on `window.__theoFeedWalk`. */
export function feedWalkBootKey(lane: string, sort: string, locale: string, desktop: boolean): string {
  return `${lane}:${sort}:${locale}:${desktop ? "d" : "p"}`;
}

/**
 * The walk the document starts. Matches the boot script: width, query, then user-agent.
 */
export function feedWalkClientDesktop(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  let width = window.innerWidth;
  if ((!Number.isFinite(width) || width < WALK_DESKTOP_MIN_PX) && typeof window.matchMedia === "function") {
    if (window.matchMedia(`(min-width: ${WALK_DESKTOP_MIN_PX}px)`).matches) width = WALK_DESKTOP_MIN_PX;
  }
  return walkDesktopSurface({
    width,
    userAgent: window.navigator.userAgent,
    query: params.get("desktop") ?? params.get("surface"),
  });
}

export function feedWalkBootPlan(pathname: string, search: string, signedIn: boolean): FeedWalkBootPlan {
  const plan = new Function(`${FEED_WALK_BOOT_PLAN_JS}; return theoFeedBootPlan`)() as (
    pathname: string,
    search: string,
    signedIn: boolean
  ) => FeedWalkBootPlan;
  return plan(pathname, search, signedIn);
}

/** Session supabase-js already stored. Does not wait for a token refresh. */
export function readPersistedAuth(): { userId: string; accessToken: string } | null {
  if (typeof window === "undefined") return null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { access_token?: unknown; user?: { id?: unknown } };
      const accessToken = typeof parsed.access_token === "string" ? parsed.access_token : "";
      const userId = typeof parsed.user?.id === "string" ? parsed.user.id : "";
      if (accessToken && userId) return { userId, accessToken };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Starts POST /api/feed/walk as the document parses, on `/` and `/feed` only.
 * `locale` is the same value the server rendered into the page.
 */
export function feedWalkBootScript(locale: Locale): string {
  return `try{${FEED_WALK_BOOT_PLAN_JS}
function theoWalkDesktop(){
  var wide=false;
  try{wide=window.matchMedia("(min-width: ${WALK_DESKTOP_MIN_PX}px)").matches;}catch(e){}
  if(!wide&&typeof window.innerWidth==="number"&&window.innerWidth>=${WALK_DESKTOP_MIN_PX})wide=true;
  var query=false;
  try{var params=new URLSearchParams(location.search||"");var flag=(params.get("desktop")||params.get("surface")||"").toLowerCase();query=flag==="1"||flag==="desktop"||flag==="true";}catch(e){}
  if(wide||query)return true;
  var agent=navigator.userAgent||"";
  if(/Mobile|Android|iPhone|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(agent))return false;
  return /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i.test(agent);
}
var path=location.pathname||"/";
var signedIn=false,token="";
try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(!k||k.indexOf("sb-")!==0||k.slice(-11)!=="-auth-token")continue;var raw=localStorage.getItem(k);if(!raw)continue;var parsed=JSON.parse(raw);if(parsed&&typeof parsed.access_token==="string"&&parsed.user&&typeof parsed.user.id==="string"){signedIn=true;token=parsed.access_token;break;}}}catch(e){}
var plan=theoFeedBootPlan(path,location.search||"",signedIn);
if(plan){var desktop=theoWalkDesktop();
var key=plan.lane+":"+plan.sort+":"+${JSON.stringify(locale)}+":"+(desktop?"d":"p");
var headers={"content-type":"application/json"};
if(token) headers.authorization="Bearer "+token;
var endpoint="/api/feed/walk"+(desktop?"?desktop=1":"");
window.__theoFeedWalk={key:key,promise:fetch(endpoint,{method:"POST",headers:headers,body:JSON.stringify({cursor:null,lane:plan.lane,sort:plan.sort,locale:${JSON.stringify(locale)},desktop:desktop,width:window.innerWidth||0})})};}
}catch(err){}`;
}
