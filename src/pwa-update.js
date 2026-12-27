// Phone app only: register the offline cache and tell you when an update has downloaded.
// Reloading is always your choice; every set is already saved on the phone as you type it.
(function () {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller; // false on the very first install
  let shown = false;
  function showUpdate() {
    if (shown || !hadController) return;
    shown = true;
    const bar = document.createElement("div");
    bar.className = "updbar";
    bar.setAttribute("role", "status");
    bar.innerHTML = '<span>A new version of the app is ready. Your workouts are kept.</span>' +
      '<button type="button" class="btn sm primary" data-upd="reload">Reload</button>' +
      '<button type="button" class="btn sm ghost" data-upd="later">Later</button>';
    bar.querySelector('[data-upd="reload"]').addEventListener("click", () => location.reload());
    bar.querySelector('[data-upd="later"]').addEventListener("click", () => bar.remove());
    document.body.appendChild(bar);
  }
  navigator.serviceWorker.addEventListener("controllerchange", showUpdate);
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
      const check = () => reg.update().catch(() => {});
      // A home-screen app often resumes instead of reloading, so look for updates whenever it comes back.
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      setInterval(check, 30 * 60e3);
    }).catch(() => {});
  });
})();
