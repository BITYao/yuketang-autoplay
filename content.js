(() => {
  "use strict";

  const videoPath = /^\/ai-workspace\/lms-graph\/\d+\/video\/\d+\/?$/;
  const playbackRate = 2;
  const nextVideoDelay = 2500;
  const attempts = new WeakMap();
  const observer = new MutationObserver(findAddedVideos);
  let observing = false;

  function getVideoRoute() {
    if (!videoPath.test(location.pathname)) return null;

    const nodeId = new URLSearchParams(location.search).get("node_id");
    return `${location.pathname.replace(/\/$/, "")}?node_id=${nodeId ?? ""}`;
  }

  function isCurrentVideo(video, attempt) {
    return video.isConnected &&
      attempts.get(video) === attempt &&
      video.currentSrc === attempt.source &&
      getVideoRoute() === attempt.route;
  }

  async function playVideo(video, attempt) {
    try {
      await video.play();
    } catch (error) {
      if (error.name !== "NotAllowedError" || !isCurrentVideo(video, attempt) ||
          video.muted || !video.paused) return;

      video.muted = true;
      try {
        await video.play();
      } catch {
        if (video.currentSrc === attempt.source && video.paused) video.muted = false;
      }
    }
  }

  function selectXtPlayerSpeed(video, player) {
    const menu = player.querySelector(".xt_video_player_speed");
    const option = menu?.querySelector(`li[data-speed="${playbackRate}"]`);
    if (!option) return;

    if (option.classList.contains("xt_video_player_common_active")) {
      video.playbackRate = playbackRate;
      return;
    }

    // XtPlayer's speed menu expects pointer motion before a selection.
    const bounds = menu.getBoundingClientRect();
    const pointer = { bubbles: true, clientX: Math.round(bounds.left), clientY: Math.round(bounds.top) };
    menu.dispatchEvent(new MouseEvent("mouseover", pointer));
    menu.dispatchEvent(new MouseEvent("mousemove", { ...pointer, clientX: pointer.clientX + 1 }));
    option.click();
    menu.dispatchEvent(new MouseEvent("mouseout", pointer));
  }

  function startVideo(video, attempt, player) {
    if (!isCurrentVideo(video, attempt) || video.ended) return;

    if (player) selectXtPlayerSpeed(video, player);
    else video.playbackRate = playbackRate;

    if (video.paused) void playVideo(video, attempt);
  }

  function prepareVideo(video, route) {
    if (!video.isConnected || video.readyState < HTMLMediaElement.HAVE_METADATA ||
        video.ended || !video.currentSrc) return;

    const source = video.currentSrc;
    if (attempts.get(video)?.source === source) return;

    const attempt = { source, route };
    attempts.set(video, attempt);

    const player = video.closest(".xt_video_player_container");
    if (player) {
      // XtPlayer initializes its selected rate in its own loadedmetadata handler.
      window.setTimeout(() => startVideo(video, attempt, player), 0);
    } else {
      startVideo(video, attempt, null);
    }
  }

  function findAddedVideos(records) {
    const route = getVideoRoute();
    if (!route) return;

    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLVideoElement) {
          prepareVideo(node, route);
        } else if (node instanceof Element) {
          for (const video of node.querySelectorAll("video")) prepareVideo(video, route);
        }
      }
    }
  }

  function syncRoute() {
    const route = getVideoRoute();
    if (!route) {
      observer.disconnect();
      observing = false;
      return;
    }

    if (!observing) {
      observer.observe(document, { childList: true, subtree: true });
      observing = true;
    }

    for (const video of document.querySelectorAll("video")) prepareVideo(video, route);
  }

  function nextVideoInDirectory() {
    const directory = document.querySelector(
      ".learning-space-student-knowledge-nav .nav-list, .learning-space-student-chapter-nav .nav-list"
    );
    if (!directory) return;

    const rows = Array.from(directory.querySelectorAll(".leaf-item"));
    const index = rows.findIndex(row => row.classList.contains("is-active"));
    if (index < 0) return;

    const next = rows.slice(index + 1).find(row => {
      const label = row.querySelector(".leaf-item-tag")?.textContent.trim();
      return /^(视频|片段|video|video fragment|clip)$/i.test(label ?? "");
    });
    if (next && !next.querySelector(".icon-suoding")) next.click();
  }

  function advanceToNextVideo(video) {
    const page = video.closest(".learning-space-video");
    const controls = page?.querySelector(".learning-space-control-unit");

    // The site's Next Unit control has the ordered list even when sections are collapsed.
    const navigation = controls?.__vue__?._setupProxy;
    const units = navigation?.navigationLeafList;
    if (!Array.isArray(units) || typeof navigation.getCurrentLeafIndex !== "function" ||
        typeof navigation.handleUnitChange !== "function" || typeof navigation.isUnitLocked !== "function") {
      nextVideoInDirectory();
      return;
    }

    const index = navigation.getCurrentLeafIndex(units);
    if (index < 0) return;

    const next = units.slice(index + 1).find(unit => unit?.leaf_type === 0 || unit?.leaf_type === "0");
    if (!next || navigation.isUnitLocked(next)) return;

    navigation.handleUnitChange(next);
  }

  document.addEventListener("loadedmetadata", (event) => {
    const route = getVideoRoute();
    if (route && event.target instanceof HTMLVideoElement) prepareVideo(event.target, route);
  }, true);

  document.addEventListener("ended", (event) => {
    const video = event.target;
    if (!event.isTrusted || !(video instanceof HTMLVideoElement) ||
        !video.closest(".learning-space-video .learning-center-player")) return;

    const attempt = attempts.get(video);
    if (!attempt || attempt.advancing || !isCurrentVideo(video, attempt)) return;

    attempt.advancing = true;
    // Let the player's own end-of-video handlers run before leaving the page.
    window.setTimeout(() => {
      attempt.advancing = false;
      if (video.ended && isCurrentVideo(video, attempt)) advanceToNextVideo(video);
    }, nextVideoDelay);
  }, true);

  window.navigation?.addEventListener("currententrychange", syncRoute);
  window.addEventListener("popstate", syncRoute);
  syncRoute();
})();
