    // Set the shell mode before the first paint on an existing Home Screen install.
    document.documentElement.toggleAttribute("data-grocery-standalone", navigator.standalone === true || matchMedia("(display-mode: standalone)").matches);
    // Only an early download hint for configured browsers. The app still validates the
    // workspace and waits for Google Auth and a fresh grant before reading any list data.
    try {
      if (localStorage.getItem("grocery_workspaces_v1") || localStorage.getItem("grocery_custom_firebase_config")) {
        const preload = document.getElementById("groceryFirestorePreload");
        preload.href = preload.dataset.src;
      }
    } catch (_) { /* The connection UI reports unavailable storage. */ }
