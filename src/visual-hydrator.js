(function (root) {
  "use strict";

  const LOADER_SELECTOR =
    'mat-progress-spinner, mat-progress-bar, [role="progressbar"], [aria-busy="true"]';
  const containerSrcCache = new WeakMap();

  function findScrollableContainer(panelEl, rootEl) {
    const start =
      (panelEl && panelEl.querySelector && panelEl.querySelector(".markdown-main-panel")) ||
      rootEl ||
      panelEl;
    if (!start) return null;

    let cur = start;
    while (cur) {
      const hasOverflow = cur.scrollHeight > cur.clientHeight + 10;
      let overflowY = "";
      if (typeof getComputedStyle === "function" && cur.nodeType === 1) {
        try {
          overflowY = getComputedStyle(cur).overflowY || "";
        } catch {
          overflowY = "";
        }
      } else if (cur.style && cur.style.overflowY) {
        overflowY = cur.style.overflowY;
      }

      if (hasOverflow && (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay")) {
        return cur;
      }
      if (cur === panelEl) break;
      cur = cur.parentElement;
    }

    return panelEl || rootEl || start;
  }

  function createAbortError(message = "Export cancelled") {
    if (typeof DOMException === "function") {
      return new DOMException(message, "AbortError");
    }
    const err = new Error(message);
    err.name = "AbortError";
    return err;
  }

  function abortableSleep(ms, signal, skipSignal) {
    if (signal && signal.aborted) {
      return Promise.reject(createAbortError());
    }
    if (skipSignal && skipSignal.aborted) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        if (signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", onAbort);
        }
        if (skipSignal && typeof skipSignal.removeEventListener === "function") {
          skipSignal.removeEventListener("abort", onSkip);
        }
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(createAbortError());
      };
      const onSkip = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }, ms);

      if (signal && typeof signal.addEventListener === "function") {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      if (skipSignal && typeof skipSignal.addEventListener === "function") {
        skipSignal.addEventListener("abort", onSkip, { once: true });
      }
    });
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.style && (el.style.display === "none" || el.style.visibility === "hidden")) {
      return false;
    }
    if (el.offsetParent === null && (!el.style || el.style.position !== "fixed")) {
      // In real browsers offsetParent is null when hidden; in Node mocks offsetParent is undefined
      return el.offsetParent !== null;
    }
    return true;
  }

  function defaultMatchSource(src, cachedSources) {
    if (!src || !cachedSources) return false;
    if (cachedSources instanceof Set) {
      if (cachedSources.has(src)) return true;
      try {
        return cachedSources.has(new URL(src).origin);
      } catch {
        return false;
      }
    }
    if (cachedSources[src]) return true;
    try {
      const origin = new URL(src).origin;
      for (const key of Object.keys(cachedSources)) {
        if (key === origin || key.startsWith(origin)) return true;
      }
    } catch {
      // Ignore invalid URL
    }
    return false;
  }

  function inspectVisualLoadingState(panelEl, cachedSources = {}, matchFn = defaultMatchSource) {
    if (!panelEl || typeof panelEl.querySelectorAll !== "function") {
      return {
        containers: [],
        mountedIframes: [],
        activeLoaders: 0,
        unmountedCount: 0,
        matchedCount: 0,
        isReady: true
      };
    }

    const attachmentNodes = Array.from(
      panelEl.querySelectorAll(".attachment-container.model-assisted-ui")
    );
    const standalonePreviews = Array.from(panelEl.querySelectorAll("web-preview")).filter(
      (wp) => !wp.closest || !wp.closest(".attachment-container.model-assisted-ui")
    );

    const containers = [];
    for (let i = 0; i < attachmentNodes.length; i++) {
      const node = attachmentNodes[i];
      const hasPreview = Boolean(node.querySelector && node.querySelector("web-preview"));
      const hasIframe = Boolean(
        node.querySelector && node.querySelector('iframe[src*="usercontent.goog"]')
      );
      const hasLoader = Boolean(node.querySelector && node.querySelector(LOADER_SELECTOR));
      const isEmpty = !node.children || node.children.length === 0;
      if (hasPreview || hasIframe || hasLoader || isEmpty) {
        containers.push(node);
      }
    }
    for (let i = 0; i < standalonePreviews.length; i++) {
      containers.push(standalonePreviews[i]);
    }

    const mountedIframes = [];
    const seenIframes = new Set();
    let activeLoaders = 0;
    let unmountedCount = 0;

    for (let i = 0; i < containers.length; i++) {
      const c = containers[i];
      const iframes = c.querySelectorAll
        ? Array.from(c.querySelectorAll('iframe[src*="usercontent.goog"]'))
        : [];
      const wpEl =
        c.tagName && c.tagName.toLowerCase() === "web-preview"
          ? c
          : c.querySelector && c.querySelector("web-preview");
      const stampedSrc =
        (wpEl && typeof wpEl.getAttribute === "function" && wpEl.getAttribute("data-drm-src")) ||
        containerSrcCache.get(c) ||
        "";

      if (iframes.length === 0 && !stampedSrc) {
        unmountedCount++;
      } else if (iframes.length > 0) {
        for (let j = 0; j < iframes.length; j++) {
          const ifr = iframes[j];
          const s =
            (typeof ifr.getAttribute === "function" && ifr.getAttribute("src")) ||
            ifr.src ||
            "";
          if (s) {
            containerSrcCache.set(c, s);
            if (wpEl && typeof wpEl.setAttribute === "function") {
              wpEl.setAttribute("data-drm-src", s);
            }
          }
          if (!seenIframes.has(ifr)) {
            seenIframes.add(ifr);
            mountedIframes.push(ifr);
          }
        }
      } else if (stampedSrc) {
        // Iframe was virtualized by Gemini after mounting; keep tracking its stamped src
        const virtualRef = { getAttribute: (a) => (a === "src" ? stampedSrc : null), src: stampedSrc };
        mountedIframes.push(virtualRef);
      }

      const loaders = c.querySelectorAll ? Array.from(c.querySelectorAll(LOADER_SELECTOR)) : [];
      for (let k = 0; k < loaders.length; k++) {
        if (isElementVisible(loaders[k])) {
          activeLoaders++;
        }
      }
      if (
        typeof c.getAttribute === "function" &&
        c.getAttribute("aria-busy") === "true" &&
        isElementVisible(c)
      ) {
        activeLoaders++;
      }
    }

    let matchedCount = 0;
    const matcher = matchFn || defaultMatchSource;
    for (let i = 0; i < mountedIframes.length; i++) {
      const iframe = mountedIframes[i];
      const src =
        (typeof iframe.getAttribute === "function" && iframe.getAttribute("src")) ||
        iframe.src ||
        "";
      if (src && matcher(src, cachedSources)) {
        matchedCount++;
      }
    }

    const isReady =
      activeLoaders === 0 &&
      unmountedCount === 0 &&
      matchedCount === mountedIframes.length;

    return {
      containers,
      mountedIframes,
      activeLoaders,
      unmountedCount,
      matchedCount,
      isReady
    };
  }

  function requestFrameRebroadcast(panelEl, cachedSources = {}, matchFn = defaultMatchSource, pingedMap = null, minIntervalMs = 3000, nowFn = () => Date.now()) {
    if (!panelEl || typeof panelEl.querySelectorAll !== "function") return 0;
    const iframes = Array.from(panelEl.querySelectorAll('iframe[src*="usercontent.goog"]'));
    const matcher = matchFn || defaultMatchSource;
    const currentTime = nowFn();
    let pinged = 0;

    for (let i = 0; i < iframes.length; i++) {
      const iframe = iframes[i];
      const src = (typeof iframe.getAttribute === "function" && iframe.getAttribute("src")) || iframe.src || "";
      if (!src || matcher(src, cachedSources)) continue;
      if (pingedMap) {
        const lastAt = pingedMap.get(iframe) || 0;
        if (lastAt > 0 && currentTime - lastAt < minIntervalMs) continue;
        pingedMap.set(iframe, currentTime);
      }
      if (iframe.contentWindow && typeof iframe.contentWindow.postMessage === "function") {
        try {
          iframe.contentWindow.postMessage({ type: "DRM_REQUEST_REBROADCAST" }, "*");
          pinged++;
        } catch {
          // Ignore cross-origin postMessage restrictions if frame is detached
        }
      }
    }

    return pinged;
  }

  async function hydrateVisualReports(options) {
    const {
      panelEl,
      reportEl,
      reportUrl = "",
      scannedUrls,
      requestVisualSources,
      matchVisualSource = defaultMatchSource,
      onProgress = () => {},
      signal,
      skipSignal,
      stepWaitMs = 80,
      pollIntervalMs = 250,
      stallTimeoutMs = 30000,
      maxWaitMs = 120000,
      quiescenceMs = 400,
      retriggerAfterMs = 12000,
      maxSteps = 60,
      now = () => Date.now(),
      sleep = abortableSleep,
      findScroller = findScrollableContainer
    } = options || {};

    if (signal && signal.aborted) {
      throw createAbortError();
    }

    const scopeEl = panelEl || reportEl;
    const pingedFrames = new WeakMap();
    let sources = await requestVisualSources();
    if (signal && signal.aborted) {
      throw createAbortError();
    }

    // Immediate on-demand rebroadcast for already-mounted iframes missing from background cache
    if (requestFrameRebroadcast(scopeEl, sources, matchVisualSource, pingedFrames, 3000, now) > 0) {
      await sleep(150, signal, skipSignal);
      if (signal && signal.aborted) throw createAbortError();
      sources = await requestVisualSources();
    }

    const initialState = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);

    // Fast-path: panel already scanned for this URL and all visuals are ready
    if (
      scannedUrls &&
      reportUrl &&
      scannedUrls.has(reportUrl) &&
      initialState.isReady
    ) {
      onProgress({
        phase: "preparing",
        percent: 90,
        matchedCount: initialState.matchedCount,
        totalCount: initialState.mountedIframes.length,
        elapsedWaitMs: 0,
        message: "Preparing export…"
      });
      return { sources, fastPath: true };
    }

    const scroller = findScroller(panelEl, reportEl);
    if (!scroller) {
      return { sources, fastPath: false };
    }

    const originalScrollTop = scroller.scrollTop || 0;
    let observer = null;

    try {
      let pos = 0;
      let stepCount = 0;

      while (stepCount < maxSteps) {
        if (signal && signal.aborted) {
          throw createAbortError();
        }
        if (skipSignal && skipSignal.aborted) {
          break;
        }

        scroller.scrollTop = pos;
        stepCount++;

        const maxScroll = Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0));
        const percent = maxScroll > 0 ? Math.min(80, Math.round((pos / maxScroll) * 80)) : 80;

        sources = await requestVisualSources();
        if (signal && signal.aborted) {
          throw createAbortError();
        }

        const state = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);
        const totalExpected = Math.max(state.containers.length, state.mountedIframes.length);

        onProgress({
          phase: "scanning",
          percent,
          matchedCount: state.matchedCount,
          totalCount: totalExpected,
          elapsedWaitMs: 0,
          message: `Scanning report to load charts… (${percent}%)`
        });

        if (pos >= maxScroll) {
          break;
        }

        await sleep(stepWaitMs, signal, skipSignal);

        const updatedMax = Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0));
        const stepSize = Math.max(450, Math.floor((scroller.clientHeight || 400) * 0.9));
        const nextPos = Math.min(updatedMax, pos + stepSize);
        if (nextPos <= pos) {
          break;
        }
        pos = nextPos;
      }

      // Activity-based post-scroll wait + quiescence check
      if (!skipSignal || !skipSignal.aborted) {
        let state = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);
        const waitStart = now();
        let lastProgressTime = waitStart;
        let lastMounted = state.mountedIframes.length;
        let lastMatched = state.matchedCount;
        let lastLoaders = state.activeLoaders;
        let lastScrollHeight = scroller.scrollHeight || 0;
        let activeTargetIdx = -1;
        let activeTargetSince = waitStart;
        let wakeNotify = null;

        if (typeof MutationObserver !== "undefined" && scopeEl && scopeEl.nodeType === 1) {
          observer = new MutationObserver(() => {
            if (wakeNotify) {
              const fn = wakeNotify;
              wakeNotify = null;
              fn();
            }
          });
          observer.observe(scopeEl, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["src", "aria-busy"]
          });
        }

        while (true) {
          if (signal && signal.aborted) {
            throw createAbortError();
          }
          if (skipSignal && skipSignal.aborted) {
            break;
          }

          sources = await requestVisualSources();
          if (signal && signal.aborted) {
            throw createAbortError();
          }
          // Ask any mounted-but-uncached live iframe to re-send its in-memory visual source
          requestFrameRebroadcast(scopeEl, sources, matchVisualSource, pingedFrames, 3000, now);
          state = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);

          const currentHeight = scroller.scrollHeight || 0;
          if (
            state.mountedIframes.length > lastMounted ||
            state.matchedCount > lastMatched ||
            state.activeLoaders < lastLoaders ||
            currentHeight !== lastScrollHeight
          ) {
            lastProgressTime = now();
            lastMounted = state.mountedIframes.length;
            lastMatched = state.matchedCount;
            lastLoaders = state.activeLoaders;
            lastScrollHeight = currentHeight;
          }

          if (state.isReady) {
            await sleep(quiescenceMs, signal, skipSignal);
            if (signal && signal.aborted) throw createAbortError();
            if (skipSignal && skipSignal.aborted) break;
            sources = await requestVisualSources();
            const quietState = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);
            if (quietState.isReady) {
              state = quietState;
              break;
            }
            state = quietState;
            lastProgressTime = now();
          }

          const currentNow = now();
          const elapsedWaitMs = currentNow - waitStart;
          const stallElapsed = currentNow - lastProgressTime;

          if (stallElapsed >= stallTimeoutMs || elapsedWaitMs >= maxWaitMs) {
            console.debug(
              `[DeepResearchMD] Visual wait ended (${stallElapsed >= stallTimeoutMs ? "stall" : "maxWait"}): ${state.matchedCount}/${Math.max(state.containers.length, state.mountedIframes.length)} ready.`
            );
            break;
          }

          if (state.unmountedCount > 0 || state.matchedCount < state.mountedIframes.length) {
            const pendingIndices = [];
            for (let ci = 0; ci < state.containers.length; ci++) {
              const c = state.containers[ci];
              const iframe = c.querySelector && c.querySelector('iframe[src*="usercontent.goog"]');
              const wpEl =
                c.tagName && c.tagName.toLowerCase() === "web-preview"
                  ? c
                  : c.querySelector && c.querySelector("web-preview");
              const src =
                (iframe && ((typeof iframe.getAttribute === "function" && iframe.getAttribute("src")) || iframe.src)) ||
                (wpEl && typeof wpEl.getAttribute === "function" && wpEl.getAttribute("data-drm-src")) ||
                containerSrcCache.get(c) ||
                "";
              if (!src || !matchVisualSource(src, sources)) {
                pendingIndices.push(ci);
              }
            }

            if (pendingIndices.length > 0) {
              const activeStillPending = activeTargetIdx >= 0 && pendingIndices.includes(activeTargetIdx);
              const dwellElapsed = currentNow - activeTargetSince;
              const shouldAdvance = !activeStillPending;
              const shouldRotate = activeStillPending && pendingIndices.length > 1 && dwellElapsed >= retriggerAfterMs;

              if (shouldAdvance || shouldRotate) {
                let nextIdx;
                if (shouldAdvance) {
                  // Pick the next pending index after the last active one (wraps around cleanly)
                  nextIdx = pendingIndices.find((pi) => pi > activeTargetIdx);
                  if (nextIdx == null) nextIdx = pendingIndices[0];
                } else {
                  const curPos = pendingIndices.indexOf(activeTargetIdx);
                  nextIdx = pendingIndices[(curPos + 1) % pendingIndices.length];
                }
                const targetContainer = state.containers[nextIdx];
                activeTargetIdx = nextIdx;
                activeTargetSince = currentNow;
                if (targetContainer && typeof targetContainer.scrollIntoView === "function") {
                  try {
                    targetContainer.scrollIntoView({ behavior: "instant", block: "center" });
                  } catch {
                    // Ignore scrollIntoView errors
                  }
                }
              }
            }
          } else {
            activeTargetIdx = -1;
          }

          const totalExpected = Math.max(state.containers.length, state.mountedIframes.length);
          const waitPct =
            totalExpected > 0
              ? 82 + Math.round((state.matchedCount / totalExpected) * 13)
              : 90;
          onProgress({
            phase: "waiting",
            percent: Math.min(95, waitPct),
            matchedCount: state.matchedCount,
            totalCount: totalExpected,
            elapsedWaitMs,
            message:
              totalExpected > 0
                ? `Waiting for slow visuals to finish loading (${state.matchedCount}/${totalExpected} ready)…`
                : "Waiting for visuals to finish loading…"
          });

          await Promise.race([
            sleep(pollIntervalMs, signal, skipSignal),
            new Promise((resolve) => {
              wakeNotify = resolve;
            })
          ]);
          wakeNotify = null;
        }
      }

      if (scannedUrls && reportUrl && (!skipSignal || !skipSignal.aborted)) {
        scannedUrls.add(reportUrl);
      }

      const doneState = inspectVisualLoadingState(scopeEl, sources, matchVisualSource);
      const doneTotal = Math.max(doneState.containers.length, doneState.mountedIframes.length);
      onProgress({
        phase: "building",
        percent: 96,
        matchedCount: doneState.matchedCount,
        totalCount: doneTotal,
        elapsedWaitMs: 0,
        message: "Building Markdown preview…"
      });

      return { sources, fastPath: false };
    } finally {
      if (observer) {
        observer.disconnect();
      }
      scroller.scrollTop = originalScrollTop;
    }
  }

  const api = {
    findScrollableContainer,
    abortableSleep,
    inspectVisualLoadingState,
    requestFrameRebroadcast,
    hydrateVisualReports
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.VisualHydrator = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
