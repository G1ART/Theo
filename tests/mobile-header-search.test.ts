/**
 * Mobile header search is one magnifier below `lg`, and it opens the
 * same results as the desktop right-rail search. It does not add a
 * second search engine or a second field on the results page.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hitTarget } from "../src/components/ds/buttonStyles";
import { messages } from "../src/lib/i18n/messages";
import { shellSearchHref } from "../src/lib/search/shellSearchHref";
import { isShellRoute } from "../src/lib/shell/routes";

const ROOT = path.resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const header = read("src/components/Header.tsx");
const rail = read("src/components/shell/rail/MyConnectionRail.tsx");
const results = read("src/app/search/SearchClient.tsx");
const hrefSource = read("src/lib/search/shellSearchHref.ts");

assert.equal(shellSearchHref("  blue tree  "), "/search?q=blue%20tree");
assert.equal(shellSearchHref("이목"), `/search?q=${encodeURIComponent("이목")}`);
assert.equal(shellSearchHref("100%"), "/search?q=100%25");
assert.equal(shellSearchHref(""), "/people");
assert.equal(shellSearchHref("   "), "/people");
assert.equal(hrefSource.includes("searchDiscoverArtworks"), false);
assert.equal(header.includes("searchDiscoverArtworks"), false);

assert.equal(messages.en["shell.searchOpen"], "Search");
assert.equal(messages.ko["shell.searchOpen"], "검색");
assert.equal(messages.en["shell.searchPlaceholder"], "Search");
assert.equal(messages.ko["shell.searchPlaceholder"], "검색");
assert.equal(messages.en["shell.searchClear"], "Clear");
assert.equal(messages.ko["shell.searchClear"], "지우기");

assert.match(hitTarget, /\bmin-h-11\b/);
assert.match(hitTarget, /\bmin-w-11\b/);

assert.match(header, /const \[mobileSearchOpen, setMobileSearchOpen\] = useState\(false\)/);
assert.match(header, /shellRoute \? "flex lg:hidden" : "flex"/);
assert.match(header, /matchMedia\("\(min-width: 1024px\)"\)/);

const triggerAt = header.indexOf("data-mobile-search");
const trigger = header.slice(triggerAt, header.indexOf("</button>", triggerAt));
assert.ok(triggerAt > header.indexOf("<header"), "magnifier lives in the header");
assert.match(trigger, /lg:hidden/);
assert.match(trigger, /\$\{hitTarget\}/);
assert.match(trigger, /aria-label=\{t\("shell\.searchOpen"\)\}/);
assert.match(trigger, /<SearchGlyph \/>/);
assert.equal(/>\s*\{t\(/.test(trigger), false, "magnifier has no visible text label");
assert.equal(/lg:(inline-flex|flex|block|inline)\b/.test(trigger), false);

const avatarAt = header.indexOf("href={mobileProfileHref}");
const menuAt = header.indexOf("aria-controls={mobilePanelId}");
assert.ok(triggerAt < avatarAt, "magnifier is before the account icon");
assert.ok(triggerAt < menuAt, "magnifier is in the header actions, before the menu");

const bannerAt = header.indexOf('data-tour="acting-as-banner"');
assert.ok(bannerAt !== -1 && bannerAt < header.indexOf("<header"));
assert.equal(header.slice(bannerAt, header.indexOf("<header")).includes("data-mobile-search"), false);

assert.match(header, /\{mobileSearchOpen && \(/);
assert.match(header, /pathname !== "\/search"/);
const formMarker = header.indexOf("data-mobile-search-form");
const formAt = header.lastIndexOf("<form", formMarker);
assert.ok(formAt > header.indexOf("{mobileSearchOpen && ("));
const form = header.slice(formAt, header.indexOf("</form>", formAt));
assert.match(form, /\blg:hidden\b/);
assert.equal(/\blg:flex\b/.test(form), false, "expanded search stays off the desktop header");
assert.match(form, /role="search"/);
assert.match(form, /aria-label="Theo"/);
assert.match(form, /href=\{feedHomeHref\(loggedIn\)\}/);
assert.match(form, /<TheoLogo className="h-9"/);
assert.match(form, /aria-label=\{t\("shell\.searchPlaceholder"\)\}/);
assert.match(form, /aria-label=\{t\("shell\.searchClear"\)\}/);
assert.equal(form.includes("common.back"), false, "the logo is home, not back");
assert.equal(form.includes("data-mobile-search-back"), false);
assert.equal(form.indexOf("data-mobile-search-logo") < form.indexOf("<input"), true);
assert.match(form, /ref=\{mobileSearchInputRef\}/);
assert.equal(form.includes("autoFocus"), false, "landing on results must not force the keyboard");
assert.equal(form.includes("SearchGlyph"), false, "the results row has no magnifier");
assert.equal(form.includes("mobileProfileHref"), false, "account stays off the search row");
assert.match(form, /enterKeyHint="search"/);
assert.match(form, /\btext-base\b/);
assert.match(form, /\$\{hitTarget\}/);
assert.equal((header.match(/<input/g) ?? []).length, 1, "header keeps only the mobile search field");
assert.equal(header.includes("data-desktop-search"), false, "desktop search is not a bar above the shell");

const openFn = header.slice(
  header.indexOf("function openMobileSearch"),
  header.indexOf("function closeMobileSearch"),
);
assert.match(openFn, /flushSync/);
assert.match(openFn, /mobileSearchInputRef\.current\?\.focus\(\)/);

const clearFn = header.slice(
  header.indexOf("function clearMobileQuery"),
  header.indexOf("function submitMobileSearch"),
);
assert.match(clearFn, /setMobileQuery\(""\)/);
assert.equal(clearFn.includes("router"), false, "clear only empties the field");
assert.equal(clearFn.includes("shellSearchHref"), false);

const submitFn = header.slice(
  header.indexOf("function submitMobileSearch"),
  header.indexOf("if (authFrontDoor) return null"),
);
assert.match(submitFn, /shellSearchHref\(mobileQuery\)/);
assert.match(submitFn, /disarmListScrollReturn\(\)/);
assert.match(submitFn, /!href\.startsWith\("\/search"\)/);
assert.match(submitFn, /setMobileSearchOpen\(true\)/);
assert.match(submitFn, /router\.replace\(href\)/);
assert.match(submitFn, /router\.push\(href\)/);

assert.match(rail, /shellSearchHref\(q\)/);
assert.match(rail, /disarmListScrollReturn\(\)/);
assert.match(rail, /type="search"/);
assert.equal(rail.includes("data-mobile-search"), false, "desktop rail keeps its own field");
assert.match(rail, /pathname === "\/search"/);
assert.match(rail, /useSearchParams/);
assert.equal(rail.includes("data-rail-search-spacer"), false, "search keeps the rail pill");
const railSearchAt = rail.indexOf("data-rail-search");
const railNetworkAt = rail.indexOf('aria-label={t("rail.myConnection.title")}');
assert.ok(railSearchAt !== -1 && railSearchAt < railNetworkAt, "rail search stays above network");

assert.match(results, /searchParams\.get\("q"\)/);
assert.match(results, /\/search\?q=\$\{encodeURIComponent\(suggestion\)\}/);
assert.equal((results.match(/<form/g) ?? []).length, 0, "results have no second search field");
assert.equal(results.includes("data-search-page-chrome"), false);
assert.match(results, /<SearchArtworkCard/);
assert.equal(results.includes("PageHeader"), false);
assert.equal(results.includes("search.title"), false);
assert.equal(results.includes("search.lead"), false);
assert.match(results, /search\.resultsFor/);
assert.match(results, /search\.people/);
assert.match(results, /search\.artworks/);
assert.match(results, /search\.exhibitions/);
assert.equal(results.includes("peopleFirst"), false, "sections stay people, artwork, exhibition");
const resultsBody = results.slice(results.indexOf("data-search-heading"));
const peopleCall = resultsBody.indexOf("peopleBlock()");
const worksCall = resultsBody.indexOf("worksBlock()");
const showsCall = resultsBody.indexOf("showsBlock()");
assert.ok(peopleCall !== -1 && peopleCall < worksCall && worksCall < showsCall);

assert.equal(isShellRoute("/search"), true, "search uses the same shell as Explore, with no bar above it");
assert.equal(isShellRoute("/feed"), true);
const shell = read("src/components/shell/AppShell.tsx");
assert.equal(shell.includes("data-search-span"), false, "search does not grow a bar across the center");
assert.equal(shell.includes("SearchSpanBar"), false);
assert.equal(shell.includes("<Header"), false);

console.log("mobile-header-search.test.ts: ok");
