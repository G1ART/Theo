import type { Locale } from "@/lib/i18n/locale";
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
var path=location.pathname||"/";
var signedIn=false,token="";
try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(!k||k.indexOf("sb-")!==0||k.slice(-11)!=="-auth-token")continue;var raw=localStorage.getItem(k);if(!raw)continue;var parsed=JSON.parse(raw);if(parsed&&typeof parsed.access_token==="string"&&parsed.user&&typeof parsed.user.id==="string"){signedIn=true;token=parsed.access_token;break;}}}catch(e){}
var plan=theoFeedBootPlan(path,location.search||"",signedIn);
if(plan){var key=plan.lane+":"+plan.sort+":"+${JSON.stringify(locale)};
var headers={"content-type":"application/json"};
if(token) headers.authorization="Bearer "+token;
window.__theoFeedWalk={key:key,promise:fetch("/api/feed/walk",{method:"POST",headers:headers,body:JSON.stringify({cursor:null,lane:plan.lane,sort:plan.sort,locale:${JSON.stringify(locale)}})})};}
}catch(err){}`;
}
