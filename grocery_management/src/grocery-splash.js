    // Classic (non-module) safety net: runs even if the app module below — including
    // its Firebase CDN imports — fails to load, so the splash can never trap the user.
    // The module dismisses the splash on first sync; this guarantees dismissal otherwise.
    window.__dismissGrocerySplash = function () {
      var splash = document.getElementById("appLoadingSplash");
      if (!splash || splash.dataset.dismissed === "true") return;
      splash.dataset.dismissed = "true";
      splash.classList.add("is-hidden");
      document.dispatchEvent(new Event("grocery:splash-dismissed"));
      setTimeout(function () { splash.remove(); }, 150);
    };
    setTimeout(window.__dismissGrocerySplash, 8000);
