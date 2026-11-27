// Single-page routing on the Navigation API: link taps, back, and forward switch screens in place.

// The server answers each of these paths with the app page.
const ROUTES = [
  ["feed", /^\/(index\.html)?$/],
  ["picker", /^\/exercises$/],
  ["entry", /^\/entries\/(new|\d+)$/],
  ["cardio", /^\/cardio\/(new|\d+)$/],
  ["weighIn", /^\/weigh-ins\/(new|\d+)$/],
];

function matchRoute(href) {
  const url = new URL(href, location.origin);
  if (url.origin !== location.origin) return null;
  for (const [name, pattern] of ROUTES) {
    const match = url.pathname.match(pattern);
    if (match)
      return {
        name,
        id: Number(match[1]) || null,
        query: Object.fromEntries(url.searchParams),
        url: url.pathname + url.search,
      };
  }
  return null;
}

// Goes back to the feed already in this tab's history, so saved forms sit ahead of it
// instead of piling up behind it.
function returnToFeed() {
  const feed = navigation
    .entries()
    .findLast((e) => e.index < navigation.currentEntry.index && matchRoute(e.url)?.name === "feed");
  if (feed) navigation.traverseTo(feed.key);
  else navigation.navigate("/", { history: "replace" });
}

function goBack() {
  if (navigation.canGoBack) navigation.back();
  else navigation.navigate("/", { history: "replace" });
}

// Each screen scrolls in its own <main>, so its position is saved per history entry and
// restored on back, forward, or reload.
function visibleMain() {
  return [...document.querySelectorAll("main")].find((main) => main.offsetParent);
}

function saveScroll() {
  const main = visibleMain();
  if (main) sessionStorage.setItem(`scroll:${navigation.currentEntry.key}`, main.scrollTop);
}

function restoreScroll() {
  const top = sessionStorage.getItem(`scroll:${navigation.currentEntry.key}`);
  const main = visibleMain();
  if (top !== null && main) main.scrollTop = Number(top);
}

window.addEventListener("pagehide", saveScroll);

document.addEventListener("alpine:initialized", () => {
  if (["traverse", "reload"].includes(navigation.activation.navigationType))
    requestAnimationFrame(restoreScroll);
});

// The form on screen. Its unsaved edits are kept with its history entry when you leave it,
// and the form restores them when you come back with back, forward, or a reload.
let activeForm = null;

function registerForm(form) {
  activeForm = form;
}

function keptForm() {
  return navigation.currentEntry.getState()?.form ?? null;
}

const FORM_ROUTES = ["entry", "cardio", "weighIn"];
const FEED = matchRoute("/");

function app() {
  return {
    route: matchRoute(location.href) ?? FEED,

    keepForm() {
      if (activeForm && FORM_ROUTES.includes(this.route.name))
        navigation.updateCurrentEntry({ state: { form: activeForm.formState() } });
    },

    init() {
      loadIcons();
      window.addEventListener("pagehide", () => this.keepForm());
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") this.keepForm();
      });
      navigation.addEventListener("navigate", (event) => {
        // Reloads stay real reloads, so they re-read the data.
        if (
          !event.canIntercept ||
          event.hashChange ||
          event.downloadRequest ||
          event.navigationType === "reload"
        )
          return;
        const route = matchRoute(event.destination.url);
        if (!route) return;
        saveScroll();
        this.keepForm();
        event.intercept({
          scroll: "manual",
          handler: async () => {
            // A deleted or unknown record shows the feed instead.
            if (isMissing(route)) {
              this.route = FEED;
              returnToFeed();
              return;
            }
            this.route = route;
            // x-show reveals the feed on the next animation frame, so restore after it.
            await this.$nextTick();
            await new Promise(requestAnimationFrame);
            if (event.navigationType === "traverse") restoreScroll();
          },
        });
      });
      if (isMissing(this.route)) {
        this.route = FEED;
        returnToFeed();
      }
    },
  };
}
