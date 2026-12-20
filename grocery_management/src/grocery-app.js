    import { installAddItemSearch, paintListRole, setCleanupConfirmation } from './grocery-list-topbar.js';
    import { configureHomeScreen, invitedWorkspacePayload, homeScreenAuthMessage } from "./grocery-home-screen.js";
    import { installGroceryGuides } from "./grocery-guides.js?v=hub-1";
    import { installCatalogSpaces } from "./catalog/spaces.js?v=catalog-folder-1";
    import { installConnectionManager } from "./connections/manager.js";
    import { createFirebaseClient } from "../../shared/firebase-client.js";
    import { buildShoppingListShareText } from "./shopping/share.js";
    import { POLICY_DOCUMENT, DEFAULT_LIST_ID, isListId, matchingNamespace, resolveMembership, roleForList, memberStatus, canManageGrocery, changeAdminGrant, changeListGrant, preserveRvAccess } from "./grocery-access.js";
    import { DEFAULT_COLLECTIONS, readWorkspaceRegistry, saveWorkspaceRegistry, validateWorkspaceConfig,
      decodeSetupWorkspace, encodeSetupWorkspace, upsertWorkspace, workspacePresentation } from "./connections/workspaces.js";
    import { stepQuantityValue } from "./shopping/quantity.js";
    import { cleanDisplayText, normalizeProductName } from "./grocery-text.js";
    import { extractCatalogRecords, UNCATEGORIZED_LABEL } from "./catalog/records.js";
    import { ALL_CATEGORIES_VALUE, afterShoppingPaint, createCatalogView } from "./catalog/view.js?v=shopping-folder-1";
    import { createGroceryTheme } from "./grocery-theme.js";
    import { createShoppingRow, applyRowVisualState } from "./shopping/row.js";
    import { applyGroceryScreen, installGroceryOverview } from "./grocery-overview.js?v=catalog-115";
    import { createGroceryAvatar, createHouseholdDirectory, googleAvatarUrl, householdEntries, MAX_HOUSEHOLDS, cloudListKey, readListSharer, remainingFromTotals } from "./connections/households.js";
    import { createShoppingGroups } from "./shopping/groups.js";
    import { createGroceryAdminRemoveButton } from "./grocery-admin-row.js";
    import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
    import { initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver,
      GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut }
      from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

    const firestoreModuleUrl = document.getElementById("groceryFirestorePreload").dataset.src;
    let getFirestore, collection, doc, query, where, setDoc, updateDoc, deleteDoc, onSnapshot, runTransaction, writeBatch, getDocFromServer, serverTimestamp;

    const FIREBASE_SETUP_FRAGMENT = "firebase-setup";
    const GROCERY_MEMBERS_COLLECTION = "grocery_access_members";
    const normalizeMembershipEmail = (email) => {
      const value = String(email || "").trim().toLowerCase();
      return value.length <= 254 && /^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(value) ? value : "";
    };

    const DEFAULT_SHOPPING_COLLECTION = DEFAULT_COLLECTIONS.shopping;
    const DEFAULT_CATALOG_COLLECTION = DEFAULT_COLLECTIONS.catalog;
    const SHARED_SHOPPING_TABS_ENABLED = true;
    const DEFAULT_LIST_LABEL = "סופר";
    const LIST_GROUPS_COLLECTION = "grocery_list_groups";
    const MAX_LIST_NAME = 30;
    const newListRecord = (name, createdAt = 0) => ({ name, createdAt, items: new Map(), ready: false, error: false, unsubscribe: null });
    const WRITE_TIMEOUT_MS = 10000;

    // ==================== APPLICATION STATE (Starts completely empty) ====================
    const state = {
      activeTab: "shopping",
      shoppingItems: new Map(),   // item rows in the selected list only
      activeListId: DEFAULT_LIST_ID,
      lists: new Map([[DEFAULT_LIST_ID, newListRecord(DEFAULT_LIST_LABEL)]]),
      listDirectoryState: "loading",
      unsubscribeListDirectory: null,
      pendingCreatedListId: null,
      catalogSyncState: "loading",
      editingShoppingTarget: null,
      catalogProducts: new Map(), // permanentId -> { id, name, category, normalizedName, updatedAt }
      collapsedCategories: new Set(),
      selectedCatalogCategory: ALL_CATEGORIES_VALUE,
      catalogFilterQuery: "",
      editingShoppingId: null,
      editingCatalogId: null,
      activeSuggestionIdx: -1,
      firebaseApp: null,
      db: null,
      dbReady: false,
      usingCustomCollections: false,
      activeConfig: null,
      pendingSetupConfig: null,
      setupWorkspaceMode: "edit",
      workspaceProjectId: null,
      workspaces: [],
      workspaceRequestedList: null,
      pendingWorkspaceWrites: 0,
      workspaceSwitching: false,
      auth: null,
      authUser: null,
      authStage: "checking",
      authBusy: false,
      unsubAuth: null,
      unsubscribeMembership: null,
      unsubscribePolicy: null,
      selectedDirectoryUnsubs: [],
      unsubscribeRoster: null,
      rosterReady: false,
      roster: new Map(),
      grant: null,
      policyReady: false,
      accessState: "checking",
      canInvite: false,
      inviteReady: false,
      inviteListId: null,
      inviteNewAccess: "view",
      recentlySharedEmail: null,
      inviteDialogRevision: 0,
      configGeneration: 0,
      shoppingCollectionName: DEFAULT_SHOPPING_COLLECTION,
      catalogCollectionName: DEFAULT_CATALOG_COLLECTION,
      connectGeneration: 0,
      unsubCatalog: null,
      catalogQueuedGeneration: -1,
      pendingRetryFn: null,
      pendingBulkRetryFn: null,
      pendingDeleteAction: null
    };

    /**
     * Persistent DOM Map for Shopping List Rows:
     * Key: stable row ID -> Value: { rootEl, checkboxEl, qtyValueEl, nameEl, noteEl }
     * Guarantees checking/unchecking NEVER destroys or recreates row DOM nodes!
     */
    const shoppingRowDomMap = new Map();

    // ==================== DOM REFERENCES ====================
    const dom = {
      dbStatusDot: document.getElementById("dbStatusDot"),
      dbStatusText: document.getElementById("dbStatusText"),
      themeToggleBtn: document.getElementById("themeToggleBtn"),
      themeToggleIcon: document.getElementById("themeToggleIcon"),
      themeToggleMode: document.getElementById("themeToggleMode"),
      openSettingsDrawerBtn: document.getElementById("openSettingsDrawerBtn"),
      closeSettingsDrawerBtn: document.getElementById("closeSettingsDrawerBtn"),
      settingsDrawer: document.getElementById("settingsDrawer"),
      drawerSyncCard: document.getElementById("drawerSyncCard"),
      retryDrawerSyncBtn: document.getElementById("retryDrawerSyncBtn"),
      syncProblemDot: document.getElementById("syncProblemDot"),
      syncAlertAnnouncement: document.getElementById("syncAlertAnnouncement"),
      groceryWorkspaceSetupLink: document.getElementById("groceryWorkspaceSetupLink"),

      globalErrorBanner: document.getElementById("globalErrorBanner"),
      globalErrorText: document.getElementById("globalErrorText"),
      globalRetryBtn: document.getElementById("globalRetryBtn"),
      globalDismissErrBtn: document.getElementById("globalDismissErrBtn"),

      saveToast: document.getElementById("saveToast"),
      saveToastText: document.getElementById("saveToastText"),

      tabShoppingList: document.getElementById("tabShoppingList"),
      tabProductCatalog: document.getElementById("tabProductCatalog"),
      navTabShoppingBtn: document.getElementById("navTabShoppingBtn"),
      navTabCatalogBtn: document.getElementById("navTabCatalogBtn"),
      openAddShoppingItemBtn: document.getElementById("openAddShoppingItemBtn"),
      catalogThumbActions: document.getElementById("catalogThumbActions"),

      shoppingListSwitcher: document.getElementById("shoppingListSwitcher"),
      shoppingListTabs: document.getElementById("shoppingListTabs"),
      shoppingListPanel: document.getElementById("shoppingListPanel"),
      activeShoppingListStatus: document.getElementById("activeShoppingListStatus"),
      shoppingListsNotice: document.getElementById("shoppingListsNotice"),
      shoppingGuestRole: document.getElementById("shoppingGuestRole"),
      manageShoppingAccessBtn: document.getElementById("manageShoppingAccessBtn"),
      retryShoppingListsBtn: document.getElementById("retryShoppingListsBtn"),
      newShoppingListBtn: document.getElementById("newShoppingListBtn"),
      newShoppingListDialog: document.getElementById("newShoppingListDialog"),
      newShoppingListForm: document.getElementById("newShoppingListForm"),
      cancelNewShoppingListBtn: document.getElementById("cancelNewShoppingListBtn"),
      newShoppingListName: document.getElementById("newShoppingListName"),
      newShoppingListError: document.getElementById("newShoppingListError"),
      submitNewShoppingListBtn: document.getElementById("submitNewShoppingListBtn"),
      activeShoppingListTitle: document.getElementById("activeShoppingListTitle"),
      shoppingCountBadge: document.getElementById("shoppingCountBadge"),
      checkedCountText: document.getElementById("checkedCountText"),
      clearPurchasedBtn: document.getElementById("clearPurchasedBtn"),
      shareShoppingListBtn: document.getElementById("shareShoppingListBtn"),
      shoppingEmptyState: document.getElementById("shoppingEmptyState"),
      shoppingRowsContainer: document.getElementById("shoppingRowsContainer"),
      purchasedDivider: document.getElementById("purchasedDivider"),

      catalogCountBadge: document.getElementById("catalogCountBadge"),
      catalogCategorySelect: document.getElementById("catalogCategorySelect"),
      catalogFilterInput: document.getElementById("catalogFilterInput"),
      catalogEmptyState: document.getElementById("catalogEmptyState"),
      catalogCategoriesContainer: document.getElementById("catalogCategoriesContainer"),
      openAddCatalogProductBtn: document.getElementById("openAddCatalogProductBtn"),
      openBulkUploadBtn: document.getElementById("openBulkUploadBtn"),
      bulkFileInput: document.getElementById("bulkFileInput"),

      shoppingFormModal: document.getElementById("shoppingFormModal"),
      shoppingFormTitle: document.getElementById("shoppingFormTitle"),
      closeShoppingFormBtn: document.getElementById("closeShoppingFormBtn"),
      shoppingItemForm: document.getElementById("shoppingItemForm"),
      itemNameInput: document.getElementById("itemNameInput"),
      itemNameValidationMsg: document.getElementById("itemNameValidationMsg"),
      catalogSuggestionsBox: document.getElementById("catalogSuggestionsBox"),
      itemQtyInput: document.getElementById("itemQtyInput"),
      formQtyPlusBtn: document.getElementById("formQtyPlusBtn"),
      formQtyMinusBtn: document.getElementById("formQtyMinusBtn"),
      itemNoteInput: document.getElementById("itemNoteInput"),
      shoppingFormErrorBox: document.getElementById("shoppingFormErrorBox"),
      shoppingFormErrorText: document.getElementById("shoppingFormErrorText"),
      shoppingFormRetryBtn: document.getElementById("shoppingFormRetryBtn"),
      shoppingFormSubmitBtn: document.getElementById("shoppingFormSubmitBtn"),
      shoppingFormSubmitText: document.getElementById("shoppingFormSubmitText"),

      catalogFormModal: document.getElementById("catalogFormModal"),
      catalogFormTitle: document.getElementById("catalogFormTitle"),
      closeCatalogFormBtn: document.getElementById("closeCatalogFormBtn"),
      catalogProductForm: document.getElementById("catalogProductForm"),
      catalogNameInput: document.getElementById("catalogNameInput"),
      catalogDuplicateMsg: document.getElementById("catalogDuplicateMsg"),
      catalogCategoryInput: document.getElementById("catalogCategoryInput"),
      existingCategoriesDatalist: document.getElementById("existingCategoriesDatalist"),
      existingCategoryChips: document.getElementById("existingCategoryChips"),
      catalogFormErrorBox: document.getElementById("catalogFormErrorBox"),
      catalogFormErrorText: document.getElementById("catalogFormErrorText"),
      catalogFormRetryBtn: document.getElementById("catalogFormRetryBtn"),
      catalogFormSubmitBtn: document.getElementById("catalogFormSubmitBtn"),
      catalogFormSubmitText: document.getElementById("catalogFormSubmitText"),

      confirmDeleteModal: document.getElementById("confirmDeleteModal"),
      confirmDeleteTitle: document.getElementById("confirmDeleteTitle"),
      confirmDeleteDesc: document.getElementById("confirmDeleteDesc"),
      confirmDeleteErr: document.getElementById("confirmDeleteErr"),
      confirmDeleteYesBtn: document.getElementById("confirmDeleteYesBtn"),
      confirmDeleteCancelBtn: document.getElementById("confirmDeleteCancelBtn"),

      firebaseSetupModal: document.getElementById("firebaseSetupModal"),
      closeFirebaseSetupBtn: document.getElementById("closeFirebaseSetupBtn"),
      fbConfigModeBadge: document.getElementById("fbConfigModeBadge"),
      fbProjectConfigDetails: document.getElementById("fbProjectConfigDetails"),
      fbConfigTextarea: document.getElementById("fbConfigTextarea"),
      fbSetupErrorMsg: document.getElementById("fbSetupErrorMsg"),
      fbSetupHelp: document.getElementById("fbSetupHelp"),
      copyFirebaseSetupLinkBtn: document.getElementById("copyFirebaseSetupLinkBtn"),
      familyConnectionCard: document.getElementById("familyConnectionCard"),
      familyConnectionTitle: document.getElementById("familyConnectionTitle"),
      familySetupWizardLink: document.getElementById("familySetupWizardLink"),
      familyConnectionHelp: document.getElementById("familyConnectionHelp"),
      familyConnectionBtn: document.getElementById("familyConnectionBtn"),
      googleAuthBtn: document.getElementById("googleAuthBtn"),
      googleAuthLabel: document.getElementById("googleAuthLabel"),
      googleAuthCaption: document.getElementById("googleAuthCaption"),
      groceryInviteDialog: document.getElementById("groceryInviteDialog"),
      closeGroceryInviteBtn: document.getElementById("closeGroceryInviteBtn"),
      groceryInviteForm: document.getElementById("groceryInviteForm"),
      groceryInviteEmail: document.getElementById("groceryInviteEmail"),
      groceryInviteBaseline: document.getElementById("groceryInviteBaseline"),
      groceryInvitePencil: document.getElementById("groceryInvitePencil"),
      groceryInviteTitle: document.getElementById("groceryInviteTitle"),
      groceryInviteRoster: document.getElementById("groceryInviteRoster"),
      groceryInviteStatus: document.getElementById("groceryInviteStatus"),
      groceryInviteSubmitBtn: document.getElementById("groceryInviteSubmitBtn"),
      groceryInviteCopyBtn: document.getElementById("groceryInviteCopyBtn"),
      closeGroceryAdminsBtn: document.getElementById("closeGroceryAdminsBtn"),
      groceryAdminsDialog: document.getElementById("groceryAdminsDialog"),
      groceryAdminsRoster: document.getElementById("groceryAdminsRoster"),
      groceryAdminsForm: document.getElementById("groceryAdminsForm"),
      groceryAdminEmail: document.getElementById("groceryAdminEmail"),
      groceryAdminSave: document.getElementById("groceryAdminSave"),
      groceryAdminsStatus: document.getElementById("groceryAdminsStatus"),
      saveFirebaseSetupBtn: document.getElementById("saveFirebaseSetupBtn"),

      bulkImportModal: document.getElementById("bulkImportModal"),
      bulkImportTitle: document.getElementById("bulkImportTitle"),
      bulkImportStatusText: document.getElementById("bulkImportStatusText"),
      bulkImportFormatHelp: document.getElementById("bulkImportFormatHelp"),
      bulkImportRetryBtn: document.getElementById("bulkImportRetryBtn"),
      bulkImportCloseBtn: document.getElementById("bulkImportCloseBtn"),
      bulkImportTopCloseBtn: document.getElementById("bulkImportTopCloseBtn")
    };

    // ==================== MODERN WEB PLATFORM HELPERS ====================

    const prefersReducedMotionQuery =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : { matches: false };

    function runWithViewTransition(mutationFn) {
      if (
        typeof document.startViewTransition === "function" &&
        !prefersReducedMotionQuery.matches
      ) {
        try {
          return document.startViewTransition(() => {
            mutationFn();
          });
        } catch (_) {
          mutationFn();
        }
      } else {
        mutationFn();
      }
    }

    async function yieldToMainThread() {
      if (typeof globalThis.scheduler?.yield === "function") {
        await globalThis.scheduler.yield();
      } else {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    function openModalDialog(dialogEl) {
      if (!dialogEl) return;
      if (typeof dialogEl.showModal === "function") {
        if (!dialogEl.open) dialogEl.showModal();
      } else {
        dialogEl.setAttribute("open", "");
      }
    }

    function closeModalDialog(dialogEl) {
      if (!dialogEl) return;
      if (typeof dialogEl.close === "function") {
        if (dialogEl.open) dialogEl.close();
      } else {
        dialogEl.removeAttribute("open");
      }
    }

    function attachDialogLightDismissFallback(dialogEl, onDismiss) {
      if (!dialogEl) return;
      dialogEl.addEventListener("click", (event) => {
        if (event.target === dialogEl) {
          if (typeof onDismiss === "function") {
            onDismiss();
          } else {
            closeModalDialog(dialogEl);
          }
        }
      });
    }

    // ==================== APP LOADING SPLASH ====================

    // The independent classic script handles failed module or SDK downloads. If only
    // the splash asset fails, finishing app startup can still dismiss the shell.
    const dismissLoadingSplash = typeof window.__dismissGrocerySplash === "function"
      ? window.__dismissGrocerySplash
      : () => {
          const splash = document.getElementById("appLoadingSplash");
          if (!splash || splash.dataset.dismissed === "true") return;
          splash.dataset.dismissed = "true";
          splash.classList.add("is-hidden");
          document.dispatchEvent(new Event("grocery:splash-dismissed"));
          setTimeout(() => splash.remove(), 150);
        };

    // ==================== HELPER UTILITIES ====================

    function generatePermanentId() {
      if (typeof crypto !== "undefined" && crypto.randomUUID) {
        return crypto.randomUUID();
      }
      return "id_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
    }

    let toastTimer = null;
    /**
     * Top-Layer Popover API Toast notification (shown ONLY after Firestore write resolves).
     */
    function showSaveConfirmation(message = "נשמר בהצלחה") {
      dom.saveToastText.textContent = message;
      if (typeof dom.saveToast.showPopover === "function") {
        try {
          if (dom.saveToast.matches(":popover-open")) {
            dom.saveToast.hidePopover();
          }
          dom.saveToast.showPopover();
        } catch (_) {
          dom.saveToast.classList.add("toast-fallback-open");
        }
      } else {
        dom.saveToast.classList.add("toast-fallback-open");
      }

      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (typeof dom.saveToast.hidePopover === "function") {
          try {
            if (dom.saveToast.matches(":popover-open")) {
              dom.saveToast.hidePopover();
            }
          } catch (_) {}
        }
        dom.saveToast.classList.remove("toast-fallback-open");
      }, 2200);
    }

    async function executeFirestoreWrite(writePromiseFactory) {
      if (!state.db || !state.dbReady || state.authStage !== "signed-in" || state.accessState !== "allowed" || state.authBusy) {
        throw new Error("אין חיבור מאומת לרשימת הקניות. בדוק התחברות וסנכרון בתפריט.");
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("אין חיבור לאינטרנט. השמירה בענן נכשלה.");
      }

      ++state.pendingWorkspaceWrites;
      renderWorkspaceSwitch();
      let timeoutId;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("תם הזמן המוקצב לשמירה בשרת. בדוק חיבור או הרשאות Firestore."));
        }, WRITE_TIMEOUT_MS);
      });

      try {
        const result = await Promise.race([writePromiseFactory(), timeoutPromise]);
        hideGlobalError();
        return result;
      } finally {
        clearTimeout(timeoutId);
        --state.pendingWorkspaceWrites;
        renderWorkspaceSwitch();
      }
    }

    function showGlobalError(message, retryCallback) {
      state.pendingRetryFn = retryCallback;
      dom.globalErrorText.textContent = message || "השמירה במסד הנתונים נכשלה.";
      dom.globalErrorBanner.classList.remove("hidden");
    }

    function hideGlobalError() {
      state.pendingRetryFn = null;
      dom.globalErrorBanner.classList.add("hidden");
    }

    // ==================== BUILT-IN YAML & JSON PARSER ====================

    // ==================== FIREBASE CONNECTION & CUSTOM OVERRIDE ====================

    function setDbStatus(status, text) {
      const syncFailed = status === "error";
      dom.dbStatusText.textContent = syncFailed ? "הסנכרון נכשל" : text;
      if (syncFailed) dom.dbStatusText.title = text;
      else dom.dbStatusText.removeAttribute("title");
      const previouslyFailed = dom.drawerSyncCard.classList.contains("is-error");
      dom.drawerSyncCard.classList.toggle("is-error", syncFailed);
      dom.retryDrawerSyncBtn.classList.toggle("hidden", !syncFailed);
      dom.syncProblemDot.classList.toggle("hidden", !syncFailed);
      dom.openSettingsDrawerBtn.setAttribute("aria-label", syncFailed ? "פתח הגדרות ותצוגה, שגיאת סנכרון" : "פתח הגדרות ותצוגה");
      if (previouslyFailed !== syncFailed) dom.syncAlertAnnouncement.textContent = syncFailed ? "הסנכרון נכשל. פתח את תפריט ההגדרות כדי לנסות שוב." : "";
      dom.dbStatusDot.className = "status-dot ";
      if (status === "connected") {
        dom.dbStatusDot.classList.add("dot-connected");
      } else if (status === "error") {
        dom.dbStatusDot.classList.add("dot-error");
      } else {
        dom.dbStatusDot.classList.add("dot-connecting");
      }
    }

    function parseFirebaseConfigInput(rawText) {
      const trimmed = String(rawText || "").trim();
      if (!trimmed) return null;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && ((parsed.apiKey && parsed.projectId) || (parsed.version === 1 && parsed.config))) {
          return parsed;
        }
      } catch (_) {}

      const extracted = {};
      const regex = /([a-zA-Z0-9_]+)\s*:\s*["']([^"']+)["']/g;
      let match;
      while ((match = regex.exec(trimmed)) !== null) {
        extracted[match[1]] = match[2];
      }
      if (extracted.apiKey && extracted.projectId) {
        return extracted;
      }
      throw new Error("מבנה firebaseConfig לא תקין. ודא שהוא כולל לפחות apiKey ו-projectId.");
    }

    function openSetupInvite(encoded) {
      if (!encoded || encoded.length > 900) throw new Error("קישור ההגדרה אינו תקין.");
      state.pendingSetupConfig = decodeSetupWorkspace(JSON.parse(encoded));
      showFirebaseSetup("link");
    }

    function readSetupLink() {
      const url = new URL(window.location.href);
      const params = new URLSearchParams(url.hash.slice(1));
      if (!params.has(FIREBASE_SETUP_FRAGMENT)) return;
      const encoded = params.get(FIREBASE_SETUP_FRAGMENT);
      params.delete(FIREBASE_SETUP_FRAGMENT);
      url.hash = params.toString();
      window.history.replaceState(window.history.state, "", url);
      try {
        openSetupInvite(encoded);
      } catch (err) {
        state.pendingSetupConfig = null;
        showFirebaseSetup("add");
        dom.fbSetupErrorMsg.textContent = err.message;
        dom.fbSetupErrorMsg.classList.remove("hidden");
      }
    }

    function getListDirectoryRef() {
      if (!SHARED_SHOPPING_TABS_ENABLED) return null;
      // Keep the family default and any existing custom shopping collection independent.
      if ([state.shoppingCollectionName, state.catalogCollectionName].includes(LIST_GROUPS_COLLECTION)) return null;
      return collection(state.db, LIST_GROUPS_COLLECTION, state.shoppingCollectionName, "lists");
    }

    function getShoppingCollectionRef(id = state.activeListId) {
      if (id === DEFAULT_LIST_ID) return collection(state.db, state.shoppingCollectionName);
      return collection(doc(getListDirectoryRef(), id), "items");
    }

    function activeShoppingListName() {
      return state.lists.get(state.activeListId)?.name ?? DEFAULT_LIST_LABEL;
    }

    const canReadCatalog = () => canManageGrocery(state.grant);
    const canWriteCatalog = canReadCatalog;
    const canEditList = (id = state.activeListId) => roleForList(state.grant, id) === "write";

    function captureShoppingTarget(writing = true) {
      const id = state.activeListId;
      const list = state.lists.get(id);
      if (!state.db || !state.dbReady || !list?.ready || list.error || !roleForList(state.grant, id) || (writing && !canEditList(id))) return null;
      return { id, list, connection: state.connectGeneration, db: state.db, collection: getShoppingCollectionRef(id) };
    }

    function isCurrentShoppingTarget(target) {
      return Boolean(target && target.connection === state.connectGeneration && target.db === state.db &&
        target.id === state.activeListId && state.lists.get(target.id) === target.list && target.list.ready && !target.list.error);
    }

    function requireShoppingTarget(target) {
      if (!isCurrentShoppingTarget(target) || !canEditList(target.id)) throw new Error("הרשימה השתנתה או אינה מסונכרנת. לא נשמרו שינויים.");
      return target.collection;
    }

    function getCatalogCollectionRef() {
      return collection(state.db, state.catalogCollectionName);
    }

    function clearAllLoadedDataInUi() {
      state.shoppingItems.clear();
      for (const id of Array.from(shoppingRowDomMap.keys())) {
        removeShoppingRowDom(id);
      }
      refreshShoppingListLayoutAndOrders();

      state.catalogProducts.clear();
      state.selectedCatalogCategory = ALL_CATEGORIES_VALUE;
      // Clear the previous workspace’s catalog immediately, even when the tab is hidden.
      renderCatalogView();
      if (dom.shoppingFormModal.open) {
        updateAutocompleteSuggestions();
      }
    }

    function clearFirebaseSession() {
      ++state.connectGeneration;
      state.db = null;
      state.dbReady = false;
      state.unsubCatalog?.();
      state.unsubCatalog = null;
      state.unsubscribeRoster?.();
      state.unsubscribeRoster = null;
      state.rosterReady = false;
      state.roster.clear();
      resetShoppingLists();
      clearAllLoadedDataInUi();
      hideGlobalError();
      state.pendingDeleteAction = null;
      state.pendingBulkRetryFn = null;
      state.editingShoppingTarget = null;
      for (const dialog of [dom.shoppingFormModal, dom.catalogFormModal, dom.confirmDeleteModal, dom.bulkImportModal, dom.newShoppingListDialog, dom.groceryInviteDialog, dom.groceryAdminsDialog, document.getElementById('groceryRenameListDialog'), document.getElementById('groceryShareDetails'), document.getElementById('groceryHideConfirm')]) {
        closeModalDialog(dialog);
      }
    }

    function renderAuthUi() {
      const stage = state.authStage;
      const signedIn = stage === "signed-in";
      const canOpenLists = signedIn && state.accessState === "allowed";
      const needsSetup = stage === "unconfigured" || stage === "config-error";
      const isUnconfigured = stage === "unconfigured";
      dom.familySetupWizardLink.classList.toggle("hidden", !isUnconfigured);
      const signedOut = stage === "signed-out";
      const user = state.authUser;
      const account = user?.displayName || user?.email || "חשבון Google";
      document.documentElement.toggleAttribute("data-grocery-signed-in", canOpenLists);
      dom.googleAuthLabel.textContent = signedIn ? "התנתקות מ-Google" : "התחברות עם Google";
      dom.googleAuthCaption.textContent = signedIn ? account : needsSetup ? "נדרשות הגדרות חיבור" : "חשבון שקיבל הרשאה לפרויקט";
      dom.googleAuthBtn.disabled = state.authBusy || stage === "checking";
      const photoLabel = document.getElementById('groceryPhotoLabel');
      const photoChoice = document.getElementById('groceryPhotoChoice');
      const parentButton = dom.familyConnectionBtn;
      if (photoLabel.nextElementSibling !== parentButton) parentButton.before(photoLabel);
      photoLabel.hidden = !signedOut;
      photoChoice.disabled = state.authBusy;
      if (photoLabel.dataset.project !== state.workspaceProjectId) {
        photoLabel.dataset.project = state.workspaceProjectId || '';
        photoChoice.checked = false;
      }
      renderWorkspaceSwitch();
      paintGroceryNavigation();
      dom.shoppingListPanel.hidden = !canOpenLists;
      document.querySelector(".grocery-list-details").hidden = !canOpenLists;
      updateListTrash();
      dom.openAddShoppingItemBtn.disabled = !canOpenLists || !state.lists.get(state.activeListId)?.ready || !canEditList();
      dom.shareShoppingListBtn.disabled = !canOpenLists || !state.lists.get(state.activeListId)?.ready;
      dom.openAddCatalogProductBtn.disabled = !viewedCatalogReady();
      dom.openBulkUploadBtn.disabled = !viewedCatalogReady();
      updateWebCatalogNavigation();

      renderShoppingAccess();
      const blocked = signedIn && state.accessState === "denied";
      const unavailable = signedIn && state.accessState === "unavailable";
      dom.familyConnectionTitle.textContent = isUnconfigured ? "מתחילים עם רשימת קניות משפחתית" : needsSetup ? "חיבור לרשימת הקניות" : signedOut ? "כניסה לרשימת הקניות" : blocked ? "לחשבון הזה אין גישה" : unavailable ? "לא ניתן לאמת גישה" : "בודק התחברות";
      dom.familyConnectionHelp.textContent = isUnconfigured
        ? "קיבלתם קישור הזמנה? פתחו אותו כדי להתחבר עם Google. מקימים רשימה משלכם? הגדירו פרויקט Firebase פעם אחת למשפחה."
        : needsSetup ? "פתח קישור הגדרה שקיבלת או הזן את פרטי פרויקט Firebase."
        : signedOut ? "התחבר עם חשבון Google שקיבל הרשאה לרשימה."
        : blocked ? "ודא שבעל הרשימה הוסיף את כתובת חשבון ה-Google שאיתו התחברת."
        : unavailable ? "בדוק את החיבור ונסה שוב דרך תפריט ההגדרות." : "ממתין לאימות החשבון וההרשאה…";
      dom.familyConnectionBtn.classList.toggle("hidden", !needsSetup && !signedOut && !blocked);
      dom.familyConnectionBtn.disabled = state.authBusy;
      dom.familyConnectionBtn.textContent = needsSetup ? "הגדרת חיבור" : blocked ? "התנתקות והחלפת חשבון" : "התחברות עם Google";
      connectionManager?.refresh();
    }

    async function saveSharePhotoChoice(auth, config, user, enabled, isExpected = () => state.auth === auth && state.activeConfig === config) {
      const current = () => isExpected() && auth.currentUser?.uid === user.uid;
      if (!current()) return;
      const sdk = await import(firestoreModuleUrl);
      if (!current()) return;
      const db = sdk.getFirestore(auth.app);
      const policy = await sdk.getDocFromServer(sdk.doc(db, GROCERY_MEMBERS_COLLECTION, POLICY_DOCUMENT));
      if (!current()) return;
      if (policy.data()?.version !== 2 || policy.data()?.listPhotos !== 1) {
        if (enabled) throw new Error('הפרויקט הזה עדיין לא תומך בהצגת תמונת Google.');
        return;
      }
      const ref = sdk.doc(db, 'grocery_sharer_photos', user.uid);
      if (!enabled) {
        const previous = await sdk.getDocFromServer(ref);
        if (current() && previous.exists()) await sdk.runTransaction(db, tx => {
          if (!current()) throw new Error('החיבור השתנה, לא ניתן להסיר את התמונה.');
          tx.delete(ref); return Promise.resolve();
        });
        return;
      }
      const photo = googleAvatarUrl((await user.getIdTokenResult()).claims?.picture);
      if (!photo) throw new Error('בחשבון הזה לא נמצאה תמונת Google מתאימה.');
      await sdk.runTransaction(db, tx => {
        if (!current()) throw new Error('החיבור השתנה, לא ניתן לשתף את התמונה.');
        tx.set(ref, {photo}); return Promise.resolve();
      });
    }

    async function handleGoogleAuthClick(allowChecking = false) {
      if (state.authStage === "unconfigured" || state.authStage === "config-error") {
        showFirebaseSetup();
        return;
      }
      const auth = state.auth;
      if (!auth || state.authBusy || (state.authStage === "checking" && allowChecking !== true)) return;
      const signingOut = state.authStage === "signed-in";
      const photoChoice = document.getElementById('groceryPhotoChoice');
      const sharePhoto = !photoChoice.disabled && !photoChoice.closest('label').hidden && photoChoice.checked;
      const config = state.activeConfig;
      const installed = document.documentElement.hasAttribute('data-grocery-standalone');
      const homeWait = installed && !signingOut ? setTimeout(() => {
        if (state.auth === auth && state.authBusy && !auth.currentUser) {
          const message = homeScreenAuthMessage('waiting');
          dom.googleAuthCaption.textContent = message;
          dom.familyConnectionHelp.textContent = message;
        }
      }, 10000) : null;
      state.authBusy = true;
      renderAuthUi();
      try {
        if (signingOut) await signOut(auth);
        else {
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: "select_account" });
          // Avoid a cross-origin redirect fallback on GitHub Pages. The browser may block its session.
          const result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
          photoChoice.checked = false;
          try {
            await saveSharePhotoChoice(auth, config, result.user, sharePhoto);
          } catch (error) {
            if (state.auth === auth && auth.currentUser === result.user) showSaveConfirmation(error?.message || 'לא ניתן לשמור את הבחירה לגבי תמונת Google.');
          }
        }
      } catch (err) {
        if (state.auth !== auth) return;
        const code = err?.code || "";
        const cancelled = code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request";
        if (cancelled && !installed) return;
        const homeMessage = installed && !signingOut ? homeScreenAuthMessage(code) : '';
        const message = homeMessage || (signingOut ? "ההתנתקות נכשלה. אפשר לנסות שוב."
          : code === "auth/popup-blocked" || code === "auth/web-storage-unsupported" ? "החלון לא נפתח. פתחו את הרשימה בדפדפן רגיל ואפשרו חלונות קופצים."
          : code === "auth/unauthorized-domain" ? "בעל הפרויקט צריך לאשר את כתובת האתר בהגדרות ההתחברות של Firebase."
          : code === "auth/operation-not-allowed" ? "בעל הפרויקט צריך להפעיל את Google בהגדרות ההתחברות של Firebase."
          : "ההתחברות עם Google נכשלה. בדקו את החיבור ונסו שוב.");
        if (!signingOut) state.authStage = "signed-out";
        renderAuthUi();
        dom.googleAuthCaption.textContent = message;
        if (!signingOut) dom.familyConnectionHelp.textContent = message;
      } finally {
        if (homeWait !== null) clearTimeout(homeWait);
        if (state.auth === auth) {
          state.authBusy = false;
          renderWorkspaceSwitch();
          dom.googleAuthBtn.disabled = state.authStage === "checking";
          dom.familyConnectionBtn.disabled = false;
          photoChoice.disabled = false;
        }
      }
    }

    function unsubscribeFromMembership() {
      state.unsubscribeMembership?.();
      state.unsubscribePolicy?.();
      state.unsubscribeMembership = state.unsubscribePolicy = null;
      state.accessState = "checking";
      state.grant = null;
      state.policyReady = false;
      state.attributionReady = false;
      state.canInvite = false;
      state.inviteReady = false;
    }

    function watchCurrentMembership(client, auth, user) {
      const email = normalizeMembershipEmail(user.email);
      if (!email || user.emailVerified !== true) {
        state.accessState = "denied";
        renderAuthUi();
        updateShoppingCloudStatus();
        dismissLoadingSplash();
        return;
      }
      const db = client.getDatabase();
      const members = collection(db, GROCERY_MEMBERS_COLLECTION);
      const current = () => state.auth === auth && state.authUser === user && state.unsubscribeMembership === unsub;
      let member = null;
      let memberState = "checking";
      let policyReady = false, attributionReady = false, deletionReady = false;
      const supportsPolicy = matchingNamespace(state.shoppingCollectionName, state.catalogCollectionName);
      let policySettled = !supportsPolicy;
      const apply = () => {
        if (!current()) return;
        if (!policySettled && memberState === "loaded" && ["owner", "shared", "admin"].includes(member?.role)) return;
        const grant = memberState === "loaded"
          ? resolveMembership(member, email, user.uid, state.shoppingCollectionName, policyReady) : null;
        const access = grant ? "allowed" : memberState === "loaded" ? "denied" : memberState;
        const canInvite = canManageGrocery(grant) && policyReady;
        const changed = JSON.stringify(state.grant) !== JSON.stringify(grant) || state.canInvite !== canInvite;
        const restoreList = (changed && state.grant && grant) ? state.activeListId : null;
        state.grant = grant;
        state.policyReady = policyReady;
        state.attributionReady = attributionReady;
        state.deletionReady = deletionReady;
        state.accessState = access;
        state.canInvite = canInvite;
        if (changed) clearFirebaseSession();
        renderAuthUi();
        updateShoppingCloudStatus();
        if (grant && !state.dbReady) {
          state.db = db;
          state.dbReady = true;
          subscribeToCollections(state.connectGeneration, state.workspaceRequestedList ?? restoreList);
          state.workspaceRequestedList = null;
          if (canInvite) subscribeToRoster(members, state.connectGeneration);
        } else if (!grant && access !== "checking") dismissLoadingSplash();
        reconcileHouseholdWatches();
      };
      const unsub = onSnapshot(doc(members, email), { includeMetadataChanges: true }, (snapshot) => {
        if (!current()) return;
        memberState = snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites ? "checking" : "loaded";
        member = memberState === "loaded" ? snapshot.data() : null;
        apply();
      }, (err) => { member = null; memberState = err?.code === "permission-denied" ? "denied" : "unavailable"; apply(); });
      state.unsubscribeMembership = unsub;
      if (supportsPolicy) {
        state.unsubscribePolicy = onSnapshot(doc(members, POLICY_DOCUMENT), { includeMetadataChanges: true }, (snapshot) => {
          const fresh = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
          if (fresh) policySettled = true;
          policyReady = fresh && snapshot.data()?.version === 2;
          attributionReady = policyReady && snapshot.data()?.listAttribution === 1;
          deletionReady = policyReady && snapshot.data()?.listDeletion === 1;
          apply();
        }, () => { policySettled = true; policyReady = attributionReady = deletionReady = false; apply(); });
      }
    }

    const workspaceClients = new Map();
    const householdWatches = new Map();
    let householdRows = [], connectionManager, activeAdmin;
    const googleAccount = user => user?.providerData?.some(profile=>profile.providerId==='google.com') ? user : null;
    let shoppingStripEntries = new Map();
    let groceryView='overview';
    const groceryOverview=installGroceryOverview({doc:document,onOpen:key=>void openOverviewList(key),onNavigate:view=>navigateGrocery(view,true),
      onPreviewChange:()=>renderShoppingListTabs(),closeDrawer:()=>closeModalDialog(dom.settingsDrawer),
      onRename:renameOverviewList,onDelete:(key,entry)=>void deleteOverviewList(key,entry)});
    // Catalog selection owns a separate scope; the selected shopping workspace,
    // shopping list, and shopping-autocomplete catalog stay where they were.
    let visibleCatalog=null, editCatalogScope=null, importCatalogScope=null;
    const emptyCatalog=new Map();
    function webCatalogOptions(){
      const spaces=[];let pending=false;
      if(!navigator.onLine||document.hidden)return {spaces,pending};
      for(const entry of state.workspaces){
        const key=entry.config.projectId,name=entry.label||key;
        if(key===state.workspaceProjectId){
          if(state.authStage==='checking'||state.accessState==='checking')pending=true;
          const account=googleAccount(state.authUser);
          if(account&&state.authStage==='signed-in'&&state.accessState==='allowed'&&canReadCatalog()&&state.db)
            spaces.push({key,name,detail:account.email,accountKey:account.uid,active:true});
        }else{
          if(!matchingNamespace(entry.collections.shopping,entry.collections.catalog))continue;
          const watcher=householdWatches.get(key);
          if(!watcher||['checking','unavailable'].includes(watcher.access))pending=true;
          if(watcher?.catalogBridge?.current())spaces.push({key,name,detail:watcher.account.email,accountKey:watcher.account.uid,bridge:watcher.catalogBridge});
        }
      }
      return {spaces,pending};
    }
    function closeWebCatalog(){
      visibleCatalog?.dispose?.();visibleCatalog=null;dismissCatalogPicker();
      dom.catalogCategoriesContainer.replaceChildren();
      closeModalDialog(dom.catalogFormModal);closeModalDialog(dom.bulkImportModal);
      editCatalogScope=null;importCatalogScope=null;state.pendingBulkRetryFn=null;
    }
    const catalogSpaces=installCatalogSpaces(document,{getState:webCatalogOptions,
      show:()=>{closeWebCatalog();navigateGrocery('catalog-pick',true);reconcileHouseholdWatches();},onChoose:openWebCatalog});
    function openWebCatalog(choice){
      const db=choice.active?state.db:choice.bridge.db, shopping=choice.active?state.shoppingCollectionName:choice.bridge.shopping;
      const path=choice.active?state.catalogCollectionName:choice.bridge.catalog, generation=state.connectGeneration;
      const scope={...choice,db,shopping,path,products:new Map(),status:'loading',dispose:null};
      scope.current=()=>visibleCatalog===scope&&navigator.onLine&&!document.hidden&&(choice.active?
        state.workspaceProjectId===scope.key&&state.db===db&&state.connectGeneration===generation&&state.authUser?.uid===scope.accountKey&&state.authStage==='signed-in'&&state.accessState==='allowed'&&canReadCatalog():choice.bridge.current());
      visibleCatalog=scope;state.selectedCatalogCategory=ALL_CATEGORIES_VALUE;state.catalogFilterQuery='';state.collapsedCategories.clear();dom.catalogFilterInput.value='';
      navigateGrocery('catalog',true);
      if(choice.active){startCatalogSubscription(generation);return;}
      scope.dispose=onSnapshot(collection(db,path),{includeMetadataChanges:true},snapshot=>{
        if(!scope.current()||snapshot.metadata?.hasPendingWrites)return;
        scope.status=freshHouseholdSnapshot(snapshot)?'ready':'loading';scope.products.clear();
        if(scope.status==='ready')snapshot.forEach(row=>{const v=row.data(),name=cleanDisplayText(v.name||'');if(name)scope.products.set(row.id,{id:row.id,name,category:cleanDisplayText(v.category||''),normalizedName:normalizeProductName(name),updatedAt:Number(v.updatedAt||0)});});
        renderCatalogView();
      },()=>{if(scope.current()){scope.status='error';scope.products.clear();renderCatalogView();}});
    }
    const viewedCatalogProducts=()=>visibleCatalog?.current()?(visibleCatalog.active?state.catalogProducts:visibleCatalog.products):emptyCatalog;
    const viewedCatalogStatus=()=>visibleCatalog?.current()?(visibleCatalog.active?state.catalogSyncState:visibleCatalog.status):'unavailable';
    const viewedCatalogReady=(scope=visibleCatalog)=>Boolean(scope?.current()&&viewedCatalogStatus()==='ready');
    function webCatalogDestinations(){
      const scope=visibleCatalog;
      if(!viewedCatalogReady(scope))return [];
      const rows=scope.active?[...state.lists].filter(([id,list])=>list.ready&&!list.error&&canEditList(id)).map(([id,list])=>({id,name:list.name})):
        scope.bridge.lists().filter(row=>roleForList(scope.bridge.grant(),row.id)==='write');
      return rows.filter(row=>!groceryOverview.isHidden({projectId:scope.key,accountKey:scope.accountKey,listId:row.id})).map(row=>({key:cloudListKey(scope.key,row.id),id:row.id,name:row.name,scope}));
    }
    function sameCatalogDestination(choice){return choice&&webCatalogDestinations().some(row=>row.scope===choice.scope&&row.key===choice.key&&row.name===choice.name);}
    async function executeCatalogWrite(scope,operation){
      if(!viewedCatalogReady(scope))throw Error('הקטלוג השתנה. לא נשמרו שינויים.');
      ++state.pendingWorkspaceWrites;renderWorkspaceSwitch();
      let timer;
      try{
        const result=await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('לא ניתן לאמת את השמירה. בדקו את הרשימה לפני ניסיון נוסף.')),WRITE_TIMEOUT_MS);})]);
        if(scope.current())hideGlobalError();return result;
      }finally{clearTimeout(timer);--state.pendingWorkspaceWrites;renderWorkspaceSwitch();}
    }
    function paintCatalogChrome(){
      const catalog=groceryView==='catalog',valid=Boolean(visibleCatalog?.current());
      dom.catalogThumbActions.classList.toggle('hidden',!catalog||!valid);
      document.getElementById('catalogCountBadge').hidden=!catalog||!valid;
      document.getElementById('catalogStickySearch').hidden=!catalog||!valid;
      dom.openAddCatalogProductBtn.disabled=!viewedCatalogReady();dom.openBulkUploadBtn.disabled=!viewedCatalogReady();
      const status=document.getElementById('catalogScopeStatus');status.hidden=!catalog||viewedCatalogStatus()==='ready';
      status.textContent=viewedCatalogStatus()==='error'?'לא ניתן לטעון את הקטלוג.':'הקטלוג נטען או שאינו זמין כרגע.';
    }
    function updateWebCatalogNavigation(){
      const {spaces}=webCatalogOptions();dom.navTabCatalogBtn.classList.toggle('hidden',Boolean(state.grant&&!canReadCatalog()&&!spaces.length));
    }
    function syncWebCatalog(){
      catalogSpaces.sync();
      if(groceryView==='catalog'&&visibleCatalog&&!visibleCatalog.current())catalogSpaces.open();
    }
    function paintGroceryNavigation() {
      const canOpen=state.authStage==='signed-in'&&state.accessState==='allowed';
      const list=state.lists.get(state.activeListId);
      applyGroceryScreen(document,groceryView,{canOpen,canCreate:SHARED_SHOPPING_TABS_ENABLED&&Boolean(canWriteCatalog()),writable:canOpen&&list?.ready&&canEditList()});
      dom.familyConnectionCard.classList.toggle('hidden',canOpen||groceryView==='hidden'||groceryView==='catalog'||groceryView==='catalog-pick');
      if(!canOpen)document.getElementById('groceryOverviewEmpty').hidden=true;
    }
    function navigateGrocery(view, focus=false) {
      if(!['catalog','catalog-pick'].includes(view)){catalogSpaces.close();closeWebCatalog();}
      groceryView=view;
      state.activeTab=view==='catalog'?'catalog':'shopping';
      renderShoppingListTabs();
      if(view==='catalog')renderCatalogView();
      if(focus)document.getElementById(view==='list'?'activeShoppingListTitle':'groceryMainTitle')?.focus({preventScroll:true});
      if(focus)window.scrollTo({top:0,behavior:'instant'});
    }
    async function openOverviewList(key) {
      const entry=shoppingStripEntries.get(key);
      if(!entry || groceryOverview.isHidden(entry))return;
      await selectMainList(key,false);
      if(state.workspaceProjectId===entry.projectId)navigateGrocery('list',true);
    }

    async function overviewManagerTarget(key,expected) {
      const fresh=shoppingStripEntries.get(key);
      if(!fresh?.own||fresh.listId===DEFAULT_LIST_ID||fresh.projectId!==expected.projectId||fresh.accountKey!==expected.accountKey||fresh.name!==expected.name)
        throw new Error('הרשימה השתנתה. בחרו אותה מחדש.');
      if(fresh.projectId!==state.workspaceProjectId)await selectMainList(key,false);
      const list=state.lists.get(fresh.listId),db=state.db,generation=state.connectGeneration;
      const current=()=>Boolean(db&&db===state.db&&generation===state.connectGeneration&&fresh.projectId===state.workspaceProjectId&&fresh.accountKey===state.authUser?.uid&&canManageGrocery(state.grant));
      if(!current()||!list||list.name!==expected.name)throw new Error('הרשימה כבר אינה זמינה לעריכה.');
      return {id:fresh.listId,list,db,generation,current};
    }
    async function renameOverviewList(key,expected,newName) {
      const name=cleanDisplayText(newName).slice(0,MAX_LIST_NAME),normalized=normalizeProductName(name);
      if(!normalized)throw new Error('נא להזין שם לרשימה.');
      if(name===expected.name)return;
      const target=await overviewManagerTarget(key,expected);
      if([...state.lists].some(([id,list])=>id!==target.id&&normalizeProductName(list.name)===normalized))throw new Error('כבר קיימת רשימה בשם זה.');
      const ref=doc(getListDirectoryRef(),target.id);
      await executeFirestoreWrite(()=>runTransaction(target.db,async tx=>{
        const previous=(await tx.get(ref)).data();
        if(!target.current()||!previous||previous.deleted===true||previous.name!==expected.name)throw new Error('הרשימה השתנתה. לא נשמרו שינויים.');
        tx.set(ref,{...previous,name});
      }));
      showSaveConfirmation('שם הרשימה נשמר');
    }
    async function deleteOverviewList(key,expected) {
      try{
        const target=await overviewManagerTarget(key,expected);
        if(!state.deletionReady)throw new Error('מחיקת רשימות אינה זמינה כרגע בפרויקט הזה.');
        requestDeleteShoppingList(target.id);
      }catch(error){showSaveConfirmation(error.message||'לא ניתן למחוק את הרשימה.');}
    }

    const directory = createHouseholdDirectory(rows => { householdRows = rows; renderShoppingListTabs(); connectionManager?.refresh(); });
    const workspaceSource = entry => ({ id:entry.config.projectId, label:entry.label,
      shopping:entry.collections.shopping, catalog:entry.collections.catalog });
    const freshHouseholdSnapshot = snapshot => !snapshot.metadata?.fromCache && !snapshot.metadata?.hasPendingWrites;

    function mainListEntries() {
      const active = state.workspaces.find(entry => entry.config.projectId === state.workspaceProjectId);
      const rows = householdRows.filter(row => row.projectId !== state.workspaceProjectId || !state.listDirectoryState || state.listDirectoryState === 'loading');
      if (active && state.grant && navigator.onLine && document.visibilityState === 'visible') {
        const local = [...state.lists].sort(([a,x],[b,y]) => a === DEFAULT_LIST_ID ? -1 : b === DEFAULT_LIST_ID ? 1 : x.createdAt-y.createdAt || a.localeCompare(b));
        const summaries = new Map(householdRows.filter(row=>row.projectId===state.workspaceProjectId).map(row=>[row.listId,row]));
        rows.push(...householdEntries(workspaceSource(active), state.grant,
          local.map(([id,list])=>({id,name:list.name,sharer:summaries.get(id)?.sharer})),state.authUser?.uid));
      }
      if (state.grant && !active && state.workspaceProjectId) {
        for (const [id,list] of state.lists) if (roleForList(state.grant,id)) rows.push({projectId:state.workspaceProjectId,listId:id,name:list.name,own:canManageGrocery(state.grant),accountKey:state.authUser?.uid,role:roleForList(state.grant,id)});
      }
      const distinct = new Map(rows.map(row=>[cloudListKey(row.projectId,row.listId),row]));
      return new Map([...distinct].sort(([,a],[,b]) => Number(b.own)-Number(a.own) || a.projectId.localeCompare(b.projectId)));
    }

    async function selectMainList(key, moveFocus = false) {
      const entry = shoppingStripEntries.get(key);
      if (!entry) return;
      if (entry.projectId === state.workspaceProjectId) selectShoppingList(entry.listId, moveFocus);
      else {
        await selectWorkspace(entry.projectId, entry.listId);
        if (moveFocus) focusMainList(key);
      }
    }

    function focusMainList(key) {
      const target = [...dom.shoppingListTabs.querySelectorAll("[data-list-key]")].find(button => button.dataset.listKey === key);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    }

    function workspaceClient(entry) {
      const id = entry.config.projectId;
      const signature = JSON.stringify(entry.config);
      const existing = workspaceClients.get(id);
      if (existing?.signature === signature) return existing.ready;
      const create = () => {
        const client = createFirebaseClient({ initializeApp, getFirestore: app => getFirestore(app) }, entry.config, `groceryApp_${id}`);
        const auth = initializeAuth(client.app, { persistence: [browserLocalPersistence, indexedDBLocalPersistence] });
        auth.useDeviceLanguage();
        return {client, auth};
      };
      const ready = existing ? Promise.resolve(existing.ready).then(async old=>{await deleteApp(old.client.app);return create();}) : create();
      workspaceClients.set(id, {signature, ready});
      return ready;
    }

    function reconcileHouseholdWatches() {
      // Re-create only metadata listeners; never sign into a project silently
      // or download an inactive project's items or catalog.
      const visible = navigator.onLine && document.visibilityState === 'visible';
      const candidates = visible && (state.workspaces.length > 1 || state.attributionReady || connectionManager?.isOpen()) ? state.workspaces.filter(entry => matchingNamespace(entry.collections.shopping, entry.collections.catalog)).slice(0, MAX_HOUSEHOLDS) : [];
      for (const [id, watch] of householdWatches) {
        if (candidates.includes(watch.entry)) continue;
        watch.close(); householdWatches.delete(id);
        syncConnectionAdmin(id);
      }
      for (const entry of candidates) {
        const id = entry.config.projectId;
        if (householdWatches.has(id)) { householdWatches.get(id).refreshCounts(); continue; }
        const source = workspaceSource(entry), publisher = directory.open(source);
        let closed = false, unsubscribeAuth, authListeners = [], directoryListeners = [], session = 0;
        const stop = handles => { for (const dispose of handles.splice(0)) dispose(); };
        const watcher = {entry, refreshCounts:()=>{}, discovered:false, account:null, grant:null, listCount:null, admin:null, catalogBridge:null, access:'checking', close() {
          closed = true; ++session;
          unsubscribeAuth?.(); stop(authListeners); stop(directoryListeners); publisher.close();
        }};
        householdWatches.set(id, watcher);
        void Promise.resolve().then(() => workspaceClient(entry)).then(({client,auth}) => {
          if (closed) return;
          unsubscribeAuth = onAuthStateChanged(auth, async user => {
            const account = ++session;
            watcher.refreshCounts=()=>{};
            stop(authListeners); stop(directoryListeners); publisher.update(null, []);
            watcher.discovered=true;watcher.account=googleAccount(user);watcher.grant=null;watcher.listCount=null;watcher.admin=null;watcher.catalogBridge=null;watcher.access=watcher.account?'checking':'signed-out';
            updateWebCatalogNavigation();syncWebCatalog();
            syncConnectionAdmin(id);
            connectionManager?.refresh();
            const email=normalizeMembershipEmail(watcher.account?.email);
            if(!email||!user.emailVerified){
              if(watcher.account){watcher.access='denied';connectionManager?.refresh();updateWebCatalogNavigation();syncWebCatalog();}
              return;
            }
            try {
              const sdk = await import(firestoreModuleUrl);
              if (closed || account !== session) return;
              const db = sdk.getFirestore(client.app);
              const members = sdk.collection(db, GROCERY_MEMBERS_COLLECTION);
              const listsRef = sdk.collection(db, LIST_GROUPS_COLLECTION, source.shopping, 'lists');
              let member, policy, attribution, photos, deletion, policySettled=false, memberSettled=false, listAccess, watchEpoch = 0;
              const recheck = () => {
                if (closed || account !== session) return;
                const grant = policySettled && resolveMembership(member, email, user.uid, source.shopping, policy === 2);
                watcher.grant=grant||null;watcher.access=grant?'allowed':(policySettled&&memberSettled?'denied':'checking');
                connectionManager?.refresh();
                const nextAccess = JSON.stringify([grant || null, attribution === 1, photos === 1, deletion === 1]);
                if (nextAccess === listAccess) return;
                listAccess = nextAccess;watcher.listCount=null;
                watcher.canDelete=Boolean(grant&&deletion===1&&canManageGrocery(grant));
                const epoch = ++watchEpoch;
                stop(directoryListeners); watcher.refreshCounts=()=>{};watcher.admin=null;watcher.catalogBridge=null;publisher.update(null, []);syncConnectionAdmin(id);
                if (!grant){updateWebCatalogNavigation();syncWebCatalog();return;}
                const current = () => !closed && account === session && watchEpoch === epoch;
                const listFrom = (snap, id=snap.id) => freshHouseholdSnapshot(snap) && isListId(id) && snap.data()?.name ? {id,name:snap.data().name} : null;
                const rows = new Map(roleForList(grant, DEFAULT_LIST_ID) ? [[DEFAULT_LIST_ID,{id:DEFAULT_LIST_ID}]] : []);
                const sharers = new Map(), counts = new Map();
                const waiting=new Set(canManageGrocery(grant)?['directory']:Object.keys(grant.lists).filter(id=>id!==DEFAULT_LIST_ID));
                let unavailable=false;
                const publish = () => { if(current()){watcher.listCount=waiting.size||unavailable?null:rows.size;publisher.update(grant,[...rows.values()].map(row=>({...row,sharer:sharers.get(row.id),count:counts.get(row.id)})),user.uid);connectionManager?.refresh();updateWebCatalogNavigation();syncWebCatalog();} };
                let draining = false, wasActive = id===state.workspaceProjectId;
                const queue = () => {
                  if (!current() || typeof sdk.getCountFromServer!=='function') return;
                  if(id===state.workspaceProjectId){wasActive=true;return;}
                  if(wasActive){wasActive=false; counts.clear(); publish();}
                  if(draining)return;
                  const missing=[...rows.keys()].filter(listId=>!counts.has(listId));
                  if (!missing.length) return;
                  draining=true;
                  void (async () => {
                    for (let i=0;i<missing.length&&current()&&id!==state.workspaceProjectId;i+=3) {
                      await Promise.all(missing.slice(i,i+3).map(async listId=>{
                        const row=rows.get(listId);
                        if (!row || !current() || id===state.workspaceProjectId) return;
                        const items = listId===DEFAULT_LIST_ID ? sdk.collection(db,source.shopping) : sdk.collection(listsRef,listId,'items');
                        let count=null;
                        try {
                          const [all,checked]=await Promise.all([sdk.getCountFromServer(items),sdk.getCountFromServer(sdk.query(items,sdk.where('checked','==',true)))]);
                          count=remainingFromTotals(all.data().count,checked.data().count);
                        } catch { /* Unknown is not an empty list. */ }
                        if(current() && rows.get(listId)===row) counts.set(listId,count);
                      }));
                      publish();
                    }
                  })().finally(()=>{draining=false;queue();});
                };
                watcher.refreshCounts=queue;
                if (canManageGrocery(grant)) {
                  const bridge={db,shopping:source.shopping,catalog:source.catalog,grant:()=>watcher.grant,
                    lists:()=>!waiting.size&&!unavailable?[...rows.values()].map(row=>({id:row.id,name:row.id===DEFAULT_LIST_ID?DEFAULT_LIST_LABEL:row.name})):[],
                    current:()=>current()&&watcher.catalogBridge===bridge&&canManageGrocery(watcher.grant)&&auth.currentUser?.uid===user.uid&&navigator.onLine&&!document.hidden};
                  watcher.catalogBridge=bridge;
                  const admin={id,label:source.label||id,namespace:source.shopping,sdk,db,members,email,ready:false,entries:new Map(),busy:false,
                    current:()=>current()&&watcher.admin===admin&&policy===2&&canManageGrocery(watcher.grant)&&auth.currentUser?.uid===user.uid&&navigator.onLine&&document.visibilityState==='visible'};
                  watcher.admin=admin;syncConnectionAdmin(id);
                  let releaseRoster;
                  watcher.refreshAdmins=enabled=>{
                    if(!enabled){releaseRoster?.();releaseRoster=null;admin.ready=false;admin.entries.clear();syncConnectionAdmin(id);return;}
                    if(releaseRoster||!admin.current())return;
                    // Scope even the owner's query to this shopping namespace.
                    const rosterQuery=sdk.query(members,sdk.where('listCollection','==',source.shopping));
                    let listening=true;
                    const consume=snapshot=>{
                      if(!listening||!admin.current()||snapshot?.metadata?.hasPendingWrites)return;
                      admin.entries.clear();admin.ready=Boolean(snapshot&&freshHouseholdSnapshot(snapshot));
                      if(admin.ready) snapshot.forEach(row=>{
                        const address=normalizeMembershipEmail(row.id),data=row.data();
                        if(!address||!['shared','admin'].includes(data?.role))return;
                        const memberGrant=resolveMembership(data,address,null,source.shopping,true);
                        if(memberGrant)admin.entries.set(address,{grant:memberGrant});
                      });
                      syncConnectionAdmin(id);
                    };
                    const unsub=sdk.onSnapshot(rosterQuery,{includeMetadataChanges:true},consume,()=>consume(null));
                    releaseRoster=()=>{listening=false;unsub();};
                  };
                  directoryListeners.push(()=>{releaseRoster?.();watcher.refreshAdmins=null;});
                  watcher.refreshAdmins(Boolean(connectionManager?.isOpen()));
                  directoryListeners.push(sdk.onSnapshot(listsRef, {includeMetadataChanges:true}, snapshot => {
                    if (!current()) return;
                    if (!freshHouseholdSnapshot(snapshot)) { waiting.add('directory');rows.clear();counts.clear();watcher.listCount=null;publisher.update(null,[]);connectionManager?.refresh();return; }
                    waiting.delete('directory');
                    const next = new Map([[DEFAULT_LIST_ID,{id:DEFAULT_LIST_ID}]]);
                    snapshot.forEach(doc => { const list=listFrom(doc); if(list)next.set(list.id,list); });
                    for (const existing of rows.keys()) if (!next.has(existing)) { rows.delete(existing); counts.delete(existing); }
                    for (const [listId,row] of next) if(rows.get(listId)?.name!==row.name || !rows.has(listId)) rows.set(listId,row);
                    publish(); queue();
                  }, () => { if(current()) { unavailable=true;rows.clear();counts.clear();watcher.listCount=null;publisher.update(null,[]);connectionManager?.refresh(); } }));
                } else {
                  if (attribution === 1) for (const id of Object.keys(grant.lists)) {
                    const ref = sdk.doc(members,email,'share_attribution',id);
                    let stopPhoto, tick = 0;
                    directoryListeners.push(() => { ++tick; stopPhoto?.(); });
                    directoryListeners.push(sdk.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
                      if (!current()) return;
                      stopPhoto?.(); stopPhoto = undefined;
                      const turn = ++tick;
                      const valid = () => current() && tick === turn;
                      const data = freshHouseholdSnapshot(snap) ? snap.data() : null;
                      const sender = readListSharer(data);
                      if(sender)sharers.set(id,sender);else sharers.delete(id);publish();
                      const uid = data?.actor;
                      if (photos !== 1 || typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return;
                      const photoRef = sdk.doc(db,'grocery_sharer_photos',uid);
                      const witness = sdk.doc(members,email,'share_photo_witness',uid);
                      // For anyone outside the exact sender/recipient/list edge, the server denies both the proof and the photo.
                      const watchPhoto = () => { if (valid()) stopPhoto = sdk.onSnapshot(photoRef,{includeMetadataChanges:true},photoSnap=>{
                        if (!valid()) return;
                        const photo= freshHouseholdSnapshot(photoSnap) ? googleAvatarUrl(photoSnap.data()?.photo) : '';
                        if(sender) sharers.set(id,{...sender,photo}); publish();
                      },()=>{ if(valid()&&sender){ sharers.set(id,sender);publish(); } }); };
                      // Existing valid proof usually makes this a read, not a write.
                      void sdk.getDocFromServer(witness).then(async proof=>{
                        if (!valid()) return;
                        if (!Object.hasOwn(grant.lists,proof.data()?.listId || '')) await sdk.runTransaction(db,tx=>{
                          if (!valid()) throw new Error('Stale account');
                          tx.set(witness,{listId:id}); return Promise.resolve();
                        });
                        if (!valid()) return;
                        try { await sdk.getDocFromServer(photoRef); }
                        catch (error) {
                          if (!valid() || error?.code!=='permission-denied') return;
                          // A previous witness may now refer to a deleted list or former sender.
                          await sdk.runTransaction(db,tx=>{ if(!valid())throw new Error('Stale account'); tx.set(witness,{listId:id});return Promise.resolve(); });
                        }
                        watchPhoto();
                      }).catch(()=>{});
                    },()=>{++tick; stopPhoto?.();stopPhoto=undefined;if(current()){ sharers.delete(id); publish(); }}));
                  }
                  for (const id of Object.keys(grant.lists).filter(id=>id!==DEFAULT_LIST_ID)) {
                    directoryListeners.push(sdk.onSnapshot(sdk.doc(listsRef,id),{includeMetadataChanges:true}, snap=>{
                      if(!current())return;
                      if(freshHouseholdSnapshot(snap))waiting.delete(id);else waiting.add(id);
                      const item=listFrom(snap,id);
                      if(item) { if(rows.get(id)?.name!==item.name) rows.set(id,item); }
                      else { rows.delete(id); counts.delete(id); }
                      publish(); queue();
                    },()=>{if(current()){ unavailable=true;rows.delete(id);counts.delete(id);publish(); }}));
                  }
                  publish(); queue();
                }
              };
              authListeners.push(sdk.onSnapshot(sdk.doc(members,email), {includeMetadataChanges:true}, snap=>{
                memberSettled=freshHouseholdSnapshot(snap);member=memberSettled?snap.data():null;recheck();
              },error=>{member=null;memberSettled=error?.code==='permission-denied';recheck();}));
              authListeners.push(sdk.onSnapshot(sdk.doc(members,POLICY_DOCUMENT), {includeMetadataChanges:true}, snap=>{
                if (!freshHouseholdSnapshot(snap)) { policySettled=false; policy=attribution=photos=deletion=null; }
                else { policySettled=true; policy=snap.data()?.version; attribution=snap.data()?.listAttribution; photos=snap.data()?.listPhotos; deletion=snap.data()?.listDeletion; }
                recheck();
              },()=>{policy=attribution=photos=deletion=null;policySettled=false;recheck();}));
            } catch { if(!closed&&account===session){watcher.access='unavailable';publisher.update(null,[]);connectionManager?.refresh();} }
          }, () => { ++session; stop(authListeners); stop(directoryListeners); publisher.update(null,[]); watcher.access='unavailable';watcher.grant=null;watcher.admin=null;watcher.catalogBridge=null;syncConnectionAdmin(id);updateWebCatalogNavigation();syncWebCatalog();connectionManager?.refresh(); });
        }).catch(()=>{ if(!closed)publisher.update(null,[]); });
      }
      renderShoppingListTabs();
    }

    async function connectToFirebase(projectId = state.workspaceProjectId) {
      const generation = ++state.configGeneration;
      state.authStage = "checking";
      state.authUser = null;
      state.authBusy = false;
      state.unsubAuth?.();
      state.unsubAuth = null;
      unsubscribeFromMembership();
      state.auth = null;
      state.firebaseApp = null;
      clearFirebaseSession();
      renderAuthUi();
      try {
        const registry = readWorkspaceRegistry(window.localStorage);
        state.workspaces = registry.entries;
        const next = registry.entries.find(entry => entry.config.projectId === (projectId ?? registry.active));
        state.activeConfig = next?.config ?? null;
        state.workspaceProjectId = state.activeConfig?.projectId ?? null;
        reconcileHouseholdWatches();
        if (!state.activeConfig) {
          state.authStage = "unconfigured";
          renderAuthUi();
          updateShoppingCloudStatus();
          dismissLoadingSplash();
          return false;
        }
        const stored = next.collections;
        state.shoppingCollectionName = stored.shopping;
        state.catalogCollectionName = stored.catalog;
        state.usingCustomCollections = stored.shopping !== DEFAULT_SHOPPING_COLLECTION || stored.catalog !== DEFAULT_CATALOG_COLLECTION;
        const pendingClient = workspaceClient(next);
        const {client, auth} = pendingClient instanceof Promise ? await pendingClient : pendingClient;
        if (generation !== state.configGeneration) return false;
        state.firebaseApp = client.app;
        state.auth = auth;
        state.unsubAuth = onAuthStateChanged(auth, async (user) => {
          if (generation !== state.configGeneration || state.auth !== auth) return;
          if (user && state.unsubscribeMembership && state.authUser?.uid === user.uid &&
              state.authUser.email === user.email && state.authUser.emailVerified === user.emailVerified) return;
          state.authStage = user && user.providerData.some((profile) => profile.providerId === "google.com") ? "signed-in" : "signed-out";
          state.authUser = state.authStage === "signed-in" ? user : null;
          unsubscribeFromMembership();
          clearFirebaseSession();
          renderAuthUi();
          if (state.authStage !== "signed-in") {
            dismissLoadingSplash();
            return;
          }
          try {
            const sdk = await import(firestoreModuleUrl);
            if (generation !== state.configGeneration || state.auth !== auth || state.authUser !== user) return;
            ({ getFirestore, collection, doc, query, where, setDoc, updateDoc, deleteDoc, onSnapshot, runTransaction, writeBatch, getDocFromServer, serverTimestamp } = sdk);
            watchCurrentMembership(client, auth, user);
          } catch (_) {
            if (generation !== state.configGeneration || state.auth !== auth || state.authUser !== user) return;
            state.authStage = "config-error";
            clearFirebaseSession();
            renderAuthUi();
            dismissLoadingSplash();
          }
        }, () => {
          if (generation !== state.configGeneration || state.auth !== auth) return;
          state.authStage = "config-error";
          clearFirebaseSession();
          renderAuthUi();
          dismissLoadingSplash();
        });
        return true;
      } catch (err) {
        if (generation !== state.configGeneration) return false;
        state.authStage = "config-error";
        renderAuthUi();
        updateShoppingCloudStatus();
        dismissLoadingSplash();
        return false;
      }
    }

    function updateShoppingCloudStatus() {
      if (state.authStage === "unconfigured" || state.authStage === "config-error") {
        setDbStatus("idle", state.authStage === "unconfigured" ? "נדרשות הגדרות חיבור" : "בדוק את הגדרות החיבור");
        return;
      }
      if (state.authStage === "signed-out") {
        setDbStatus("idle", "נדרשת התחברות עם Google");
        return;
      }
      if (state.authStage === "signed-in" && state.accessState !== "allowed") {
        if (state.accessState === "denied" || state.accessState === "unavailable") {
          setDbStatus("error", "לא ניתן לאמת גישה לרשימת הקניות");
        } else {
          setDbStatus("connecting", "בודק הרשאת גישה…");
        }
        return;
      }
      const list = state.lists.get(state.activeListId);
      if (list?.error || state.catalogSyncState === "error") {
        setDbStatus("error", "שגיאת הרשאות / סנכרון");
      } else if (list?.ready && (!canReadCatalog() || state.catalogSyncState === "ready")) {
        const custom = state.shoppingCollectionName !== DEFAULT_SHOPPING_COLLECTION ? ` · ${state.shoppingCollectionName}` :
          state.usingCustomCollections ? ` · ${state.catalogCollectionName}` : "";
        setDbStatus("connected", `מסונכרן לענן${custom}`);
      } else {
        setDbStatus("connecting", "מתחבר ל-Firebase...");
      }
    }

    function resetShoppingLists() {
      state.unsubscribeListDirectory?.();
      state.unsubscribeListDirectory = null;
      for (const unsubscribe of state.selectedDirectoryUnsubs) unsubscribe();
      state.selectedDirectoryUnsubs = [];
      for (const list of state.lists.values()) list.unsubscribe?.();
      const hasDefault = !state.grant || Boolean(roleForList(state.grant, DEFAULT_LIST_ID));
      state.lists = hasDefault ? new Map([[DEFAULT_LIST_ID, newListRecord(DEFAULT_LIST_LABEL)]]) : new Map();
      state.activeListId = hasDefault ? DEFAULT_LIST_ID : null;
      state.listDirectoryState = "loading";
      state.pendingCreatedListId = null;
      state.catalogSyncState = "loading";
      updateShoppingListScreen();
    }

    function subscribeToCollections(generation, restoreList) {
      const init = () => {
        if (generation !== state.connectGeneration) return;
        const list = state.lists.get(state.activeListId);
        if (list?.ready || list?.error || (!list && state.listDirectoryState !== "loading")) dismissLoadingSplash();
      };
      if (state.lists.has(DEFAULT_LIST_ID)) subscribeToShoppingList(DEFAULT_LIST_ID, generation, init);
      if (!canReadCatalog()) {
        state.catalogSyncState = "unavailable";
        subscribeToSelectedLists(generation, init, restoreList);
        return;
      }
      subscribeToListDirectory(generation, restoreList);
      if (state.activeTab === "catalog") startCatalogSubscription(generation);
    }

    function queueCatalogAfterShoppingPaint(generation) {
      if (!canReadCatalog() || state.unsubCatalog || state.catalogQueuedGeneration === generation) return;
      state.catalogQueuedGeneration = generation;
      afterShoppingPaint(() => {
        if (generation !== state.connectGeneration) return;
        if (state.lists.get(state.activeListId)?.ready) startCatalogSubscription(generation);
        else state.catalogQueuedGeneration = -1;
      });
    }

    function startCatalogSubscription(generation) {
      if (generation !== state.connectGeneration || state.unsubCatalog || !state.db || !canReadCatalog()) return;
      state.unsubCatalog = onSnapshot(getCatalogCollectionRef(), { includeMetadataChanges: true }, (snapshot) => {
        if (generation !== state.connectGeneration) return;
        const previousSync = state.catalogSyncState;
        state.catalogSyncState = snapshot.metadata?.fromCache ? "loading" : "ready";
        if (previousSync === state.catalogSyncState && !snapshot.docChanges().length) return;
        state.catalogProducts.clear();
        if (state.catalogSyncState === "ready") snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const cleanName = cleanDisplayText(data.name || "");
          if (!cleanName) return;
          state.catalogProducts.set(docSnap.id, {
            id: docSnap.id, name: cleanName, category: cleanDisplayText(data.category || ""),
            normalizedName: normalizeProductName(cleanName), updatedAt: Number(data.updatedAt || 0)
          });
        });
        refreshShoppingListLayoutAndOrders();
        if (state.activeTab === "catalog") renderCatalogView();
        if (dom.shoppingFormModal.open) updateAutocompleteSuggestions();
        updateShoppingCloudStatus();
      }, (err) => {
        if (generation !== state.connectGeneration) return;
        console.error("Catalog listener error:", err);
        state.catalogSyncState = "error";
        state.catalogProducts.clear();
        refreshShoppingListLayoutAndOrders();
        if (state.activeTab === "catalog") renderCatalogView();
        if (dom.shoppingFormModal.open) updateAutocompleteSuggestions();
        updateShoppingCloudStatus();
      });
    }

    function subscribeToSelectedLists(generation, init, restoreList) {
      const ref = getListDirectoryRef();
      const ids = Object.keys(state.grant.lists).filter((id) => id !== DEFAULT_LIST_ID);
      const pending = new Set(ids);
      let failed = false;
      const update = () => {
        state.listDirectoryState = pending.size ? "loading" : failed ? "error" : "ready";
        if (restoreList && state.lists.has(restoreList)) {
          selectShoppingList(restoreList);
          restoreList = null;
        } else if (!state.lists.has(state.activeListId)) selectShoppingList(state.lists.keys().next().value ?? null);
        renderShoppingListTabs();
        updateShoppingListScreen();
        init();
      };
      if (!ref) { failed = true; pending.clear(); update(); return; }
      for (const id of ids) {
        const receive = (snapshot) => {
          if (generation !== state.connectGeneration) return;
          const cached = snapshot?.metadata.fromCache;
          if (!cached) pending.delete(id);
          const data = !cached ? snapshot?.data() : null;
          const name = cleanDisplayText(data?.name || "").slice(0, MAX_LIST_NAME);
          const current = state.lists.get(id);
          if (name && current) current.name = name;
          else if (name) {
            state.lists.set(id, newListRecord(name, Number(data.createdAt || 0)));
            subscribeToShoppingList(id, generation, init);
          } else if (current) {
            current.unsubscribe?.();
            state.lists.delete(id);
          }
          update();
        };
        state.selectedDirectoryUnsubs.push(onSnapshot(doc(ref, id), { includeMetadataChanges: true }, receive, () => { failed = true; receive(null); }));
      }
      update();
    }

    function subscribeToShoppingList(id, generation, afterSync = () => {}) {
      const list = state.lists.get(id);
      list.unsubscribe = onSnapshot(getShoppingCollectionRef(id), { includeMetadataChanges: SHARED_SHOPPING_TABS_ENABLED }, (snapshot) => {
        if (generation !== state.connectGeneration || state.lists.get(id) !== list) return;
        const wasReady = list.ready;
        list.ready = !SHARED_SHOPPING_TABS_ENABLED || !snapshot.metadata?.fromCache;
        list.error = false;
        const changes = snapshot.docChanges();
        for (const { type, doc: itemDoc } of changes) {
          if (type === "removed") list.items.delete(itemDoc.id);
          else {
            const data = itemDoc.data();
            list.items.set(itemDoc.id, {
              id: itemDoc.id, name: String(data.name || ""), quantity: String(data.quantity ?? ""),
              note: String(data.note || ""), checked: Boolean(data.checked), createdAt: Number(data.createdAt || 0)
            });
          }
        }
        if (id === state.activeListId && (changes.length || wasReady !== list.ready)) updateShoppingListScreen(wasReady && list.ready);
        else renderShoppingListTabs();
        afterSync();
      }, (err) => {
        if (generation !== state.connectGeneration || state.lists.get(id) !== list) return;
        console.error("Shopping list listener error:", err);
        list.ready = false;
        list.error = true;
        list.items.clear();
        if (id === state.activeListId) updateShoppingListScreen();
        else renderShoppingListTabs();
        afterSync();
      });
    }

    function subscribeToListDirectory(generation = state.connectGeneration, restoreList = null) {
      if (!SHARED_SHOPPING_TABS_ENABLED || !state.grant) return;
      if (!canReadCatalog()) {
        for (const unsubscribe of state.selectedDirectoryUnsubs) unsubscribe();
        state.selectedDirectoryUnsubs = [];
        subscribeToSelectedLists(generation, dismissLoadingSplash, state.activeListId);
        return;
      }
      const ref = state.db && getListDirectoryRef();
      if (!ref) {
        state.listDirectoryState = "error";
        renderShoppingListTabs();
        return;
      }
      const previous = state.unsubscribeListDirectory;
      previous?.();
      state.listDirectoryState = "loading";
      renderShoppingListTabs();
      const unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
        if (generation !== state.connectGeneration || state.unsubscribeListDirectory !== unsubscribe) return;
        state.listDirectoryState = snapshot.metadata?.fromCache ? "loading" : "ready";
        if (snapshot.metadata?.fromCache) {
          renderShoppingListTabs();
          return;
        }
        const roster = new Set([DEFAULT_LIST_ID]);
        snapshot.forEach((listDoc) => {
          if (!listDoc.id.startsWith("list-")) return;
          const data = listDoc.data();
          if (data.deleted === true) {
            if (data.cleanupPending === true && state.deletionReady) void queueListPurge(listDoc.id, generation).catch(() => {});
            return;
          }
          const name = cleanDisplayText(data.name || "").slice(0, MAX_LIST_NAME);
          if (!name) return;
          roster.add(listDoc.id);
          const current = state.lists.get(listDoc.id);
          if (current) current.name = name;
          else {
            state.lists.set(listDoc.id, newListRecord(name, Number(data.createdAt || 0)));
            subscribeToShoppingList(listDoc.id, generation);
          }
        });
        for (const [id, list] of state.lists) {
          if (roster.has(id)) continue;
          list.unsubscribe?.();
          state.lists.delete(id);
        }
        if (restoreList && state.lists.has(restoreList)) {
          selectShoppingList(restoreList);
          restoreList = null;
        } else if (!state.lists.has(state.activeListId)) selectShoppingList(DEFAULT_LIST_ID);
        renderShoppingListTabs();
        activateCreatedShoppingList();
      }, (err) => {
        if (generation !== state.connectGeneration || state.unsubscribeListDirectory !== unsubscribe) return;
        console.error("Shopping list directory listener error:", err);
        state.listDirectoryState = "error";
        renderShoppingListTabs();
      });
      state.unsubscribeListDirectory = unsubscribe;
    }

    function renderShoppingListTabs() {
      shoppingStripEntries = mainListEntries();
      const selected=cloudListKey(state.workspaceProjectId,state.activeListId);
      const rows=new Map([...shoppingStripEntries].map(([key,entry])=>{
        const list=entry.projectId===state.workspaceProjectId?state.lists.get(entry.listId):null;
        return [key,{...entry,canRename:entry.own&&entry.listId!==DEFAULT_LIST_ID,canDelete:entry.own&&entry.listId!==DEFAULT_LIST_ID&&(entry.projectId===state.workspaceProjectId?state.deletionReady:householdWatches.get(entry.projectId)?.canDelete===true),count:list?.ready?[...list.items.values()].filter(row=>!row.checked).length:list?.error?null:entry.count}];
      }));
      groceryOverview.render(rows, selected);
      updateWebCatalogNavigation();syncWebCatalog();
      dom.newShoppingListBtn.disabled = state.listDirectoryState !== 'ready' || !canWriteCatalog();
      const notice=state.listDirectoryState==='error' && Boolean(state.grant);
      dom.shoppingListsNotice.classList.toggle('hidden',!notice);
      dom.activeShoppingListTitle.textContent=state.lists.has(state.activeListId)?activeShoppingListName():'רשימת קניות';
      dom.activeShoppingListTitle.tabIndex=-1;
      renderShoppingAccess();
      paintGroceryNavigation();
      connectionManager?.refresh();
    }

    function selectShoppingList(id, moveFocus = false) {
      if (!SHARED_SHOPPING_TABS_ENABLED) return;
      if (id !== null && !state.lists.has(id)) return;
      if (id !== state.activeListId) {
        state.activeListId = id;
        for (const oldId of Array.from(shoppingRowDomMap.keys())) removeShoppingRowDom(oldId);
        hideGlobalError();
        updateShoppingListScreen();
      }
      if (!moveFocus) return;
      focusMainList(cloudListKey(state.workspaceProjectId,id));
    }

    function updateShoppingListScreen(animate = false) {
      const list = state.lists.get(state.activeListId);
      const id = state.activeListId;
      const generation = state.connectGeneration;
      const apply = () => {
        if (id !== state.activeListId || generation !== state.connectGeneration || state.lists.get(id) !== list) return;
        state.shoppingItems = list?.ready ? list.items : new Map();
        for (const rowId of Array.from(shoppingRowDomMap.keys())) {
          if (!state.shoppingItems.has(rowId)) removeShoppingRowDom(rowId);
        }
        for (const item of state.shoppingItems.values()) upsertShoppingRowDom(item);
        refreshShoppingListLayoutAndOrders();
        dom.shoppingListPanel.setAttribute("aria-busy", String(list ? !list.ready && !list.error : state.listDirectoryState === "loading"));
        dom.activeShoppingListStatus.classList.toggle("hidden", !SHARED_SHOPPING_TABS_ENABLED || Boolean(list?.ready));
        dom.activeShoppingListStatus.textContent = list?.error ? "הרשימה לא סונכרנה. בדוק בתפריט ההגדרות שהתחברת עם החשבון שקיבל הרשאה."
          : !list && state.listDirectoryState !== "loading" ? "אין רשימות זמינות בחשבון הזה." : "טוען את הרשימה…";
        dom.openAddShoppingItemBtn.disabled = !list?.ready || !canEditList();
        updateListTrash();
        dom.shareShoppingListBtn.disabled = !list?.ready;
        updateShoppingCloudStatus();
        if (state.activeTab === "catalog" && state.catalogProducts.size > 0) renderCatalogView();
        if (list?.ready) queueCatalogAfterShoppingPaint(generation);
      };
      if (animate) runWithViewTransition(apply);
      else apply();
    }

    const listPurges = new Map();
    function updateListTrash() {
      const id = state.activeListId, list = state.lists.get(id);
      const button = document.getElementById('deleteShoppingListBtn');
      button.hidden = !(state.deletionReady && canManageGrocery(state.grant) && list && id !== DEFAULT_LIST_ID);
      button.disabled = !list?.ready;
      button.setAttribute('aria-label', list ? `מחיקת ${list.name}` : 'מחיקת רשימה');
    }

    function queueListPurge(id, generation) {
      const key = `${generation}:${id}`;
      if (listPurges.has(key)) return listPurges.get(key);
      const current = () => generation === state.connectGeneration && state.deletionReady && canManageGrocery(state.grant);
      const pending = Promise.resolve().then(async () => {
        const sdk = await import(firestoreModuleUrl);
        if (!current()) throw new Error('החיבור השתנה.');
        const parent = doc(getListDirectoryRef(), id), db = state.db;
        const items = sdk.collection(parent,'items');
        while (current() && navigator.onLine) {
          const snap = await sdk.getDocsFromServer(sdk.query(items, sdk.limit(200)));
          if (!current()) break;
          if (snap.empty) {
            await executeFirestoreWrite(() => sdk.runTransaction(db, async tx => {
              const data = (await tx.get(parent)).data();
              if (!current()) throw new Error('החיבור השתנה.');
              if (data?.deleted === true && data.cleanupPending === true) tx.set(parent, {deleted:true,cleanupPending:false});
            }));
            return;
          }
          await executeFirestoreWrite(() => sdk.runTransaction(db, async tx => {
            const data = (await tx.get(parent)).data();
            if (!current() || data?.deleted !== true) throw new Error('הרשימה השתנתה.');
            snap.forEach(item => tx.delete(item.ref));
          }));
        }
        throw new Error('לא ניתן להשלים את ניקוי הפריטים כרגע.');
      }).finally(()=>listPurges.delete(key));
      listPurges.set(key,pending);
      return pending;
    }

    function requestDeleteShoppingList(id=state.activeListId) {
      const list = state.lists.get(id), generation = state.connectGeneration, db = state.db;
      const current = () => generation===state.connectGeneration && db===state.db && state.deletionReady && canManageGrocery(state.grant);
      if (!current() || id===DEFAULT_LIST_ID || !list) return;
      const ref = doc(getListDirectoryRef(),id), name=list.name;
      dom.confirmDeleteTitle.textContent = `למחוק את "${name}"?`;
      dom.confirmDeleteDesc.textContent = 'הרשימה והפריטים שלה יימחקו גם אצל מי שקיבל גישה אליה. אי אפשר לבטל את המחיקה.';
      dom.confirmDeleteErr.classList.add('hidden');
      state.pendingDeleteAction = async () => {
        if (!current() || state.lists.get(id)!==list || list.name!==name) throw new Error('הרשימה השתנתה.');
        await executeFirestoreWrite(() => runTransaction(db, async tx => {
          const data = (await tx.get(ref)).data();
          if (!current() || cleanDisplayText(data?.name || '').slice(0,MAX_LIST_NAME)!==name) throw new Error('הרשימה השתנתה.');
          tx.set(ref,{deleted:true,cleanupPending:true});
        }));
        try { await queueListPurge(id,generation); showSaveConfirmation('הרשימה נמחקה'); }
        catch { showSaveConfirmation('הרשימה הוסרה לכולם. ניקוי הפריטים ימשיך בחיבור הבא של מנהל.'); }
        navigateGrocery('overview',true);
      };
      dom.confirmDeleteModal.classList.add('grocery-top-dialog');
      dom.confirmDeleteModal.addEventListener('close',()=>dom.confirmDeleteModal.classList.remove('grocery-top-dialog'),{once:true});
      openModalDialog(dom.confirmDeleteModal);
      dom.confirmDeleteCancelBtn.focus();
    }

    function activateCreatedShoppingList() {
      const id = state.pendingCreatedListId;
      if (!id || !state.lists.has(id)) return;
      state.pendingCreatedListId = null;
      selectShoppingList(id,false);
      navigateGrocery('list',true);
    }

    function openNewShoppingList() {
      if (!SHARED_SHOPPING_TABS_ENABLED) return;
      if (state.listDirectoryState !== "ready" || !canWriteCatalog()) return;
      dom.newShoppingListName.value = "";
      dom.newShoppingListError.textContent = "";
      openModalDialog(dom.newShoppingListDialog);
    }

    async function createShoppingList(event) {
      event.preventDefault();
      if (!SHARED_SHOPPING_TABS_ENABLED || !canWriteCatalog()) return;
      const name = cleanDisplayText(dom.newShoppingListName.value).slice(0, MAX_LIST_NAME);
      const key = normalizeProductName(name);
      if (!key || key === normalizeProductName(DEFAULT_LIST_LABEL)) {
        dom.newShoppingListError.textContent = "יש לבחור שם אחר לרשימה.";
        return;
      }
      const db = state.db;
      const generation = state.connectGeneration;
      if (!db || state.listDirectoryState !== "ready") {
        dom.newShoppingListError.textContent = "לא ניתן ליצור רשימה ללא סנכרון.";
        return;
      }
      let id;
      try {
        id = `list-${encodeURIComponent(key)}`;
      } catch (_) {
        dom.newShoppingListError.textContent = "יש לבחור שם תקין לרשימה.";
        return;
      }
      if([...state.lists.values()].some(list=>normalizeProductName(list.name)===key)){dom.newShoppingListError.textContent="כבר קיימת רשימה בשם זה.";return;}
      const directoryRef = getListDirectoryRef();
      const originalId = id;
      const createdAt = Date.now();
      dom.submitNewShoppingListBtn.disabled = true;
      dom.newShoppingListError.textContent = "";
      try {
        id = await executeFirestoreWrite(() => runTransaction(db, async (transaction) => {
          for (let i=0;i<100;i++) {
            const candidate = i ? `${originalId}~r${i}` : originalId;
            const ref = doc(directoryRef, candidate);
            const existing = await transaction.get(ref);
            if (generation !== state.connectGeneration) throw new Error("החיבור השתנה. נסה שוב.");
            if (existing.data()?.deleted === true) continue;
            if (existing.exists()) {if(normalizeProductName(existing.data()?.name||'')===key)throw new Error("כבר קיימת רשימה בשם זה.");continue;}
            transaction.set(ref, { name, createdAt });
            return candidate;
          }
          throw new Error("בחרו שם אחר לרשימה.");
        }));
        if (generation !== state.connectGeneration) return;
        closeModalDialog(dom.newShoppingListDialog);
        state.pendingCreatedListId = id;
        activateCreatedShoppingList();
        showSaveConfirmation("הרשימה נוצרה");
      } catch (err) {
        dom.newShoppingListError.textContent = err?.message === "כבר קיימת רשימה בשם זה." ? err.message : "לא ניתן ליצור את הרשימה. בדוק סנכרון ונסה שוב.";
      } finally {
        dom.submitNewShoppingListBtn.disabled = false;
      }
    }

    // ==================== TAB 1: SHOPPING LIST DOM STABILITY & VIEW TRANSITIONS ====================

    /**
     * Creates a row DOM element ONCE per stable document ID (`data-id`), or updates its
     * text/checked attributes IN PLACE if it already exists.
     *
     * RTL Visual Order (Right to Left):
     * 1. Checkbox
     * 2. Quantity with + and - buttons
     * 3. Item Name
     * 4. Note
     * 5. Edit & Delete buttons
     */
    function upsertShoppingRowDom(item) {
      let entry = shoppingRowDomMap.get(item.id);
      if (!entry) {
        entry = createShoppingRow(item, {
          writable: canEditList(),
          onCheck: handleToggleShoppingItemCheck,
          onStep: handleInlineQuantityStep,
          onEdit: openEditShoppingModal,
          onDelete: requestDeleteShoppingItem,
        });
        dom.shoppingRowsContainer.appendChild(entry.rootEl);
        shoppingRowDomMap.set(item.id, entry);
      }
      applyRowVisualState(entry, item);
    }

    function removeShoppingRowDom(id) {
      const entry = shoppingRowDomMap.get(id);
      if (entry) {
        entry.rootEl.remove();
        shoppingRowDomMap.delete(id);
      }
    }

    const renderShoppingGroups = createShoppingGroups(dom.shoppingRowsContainer, dom.purchasedDivider,
      id => shoppingRowDomMap.get(id)?.rootEl);

    function refreshShoppingListLayoutAndOrders() {
      const { checkedCount, uncheckedCount, total } = renderShoppingGroups(
        Array.from(state.shoppingItems.values()), state.catalogProducts.values()
      );
      dom.shoppingEmptyState.classList.toggle("hidden", total > 0 || !state.lists.get(state.activeListId)?.ready);

      dom.shoppingCountBadge.textContent =
        uncheckedCount === 0 && total > 0 ? "הכל נקנה!" : `${uncheckedCount} לקנייה`;
      dom.checkedCountText.textContent = checkedCount > 0 ? String(checkedCount) : "";
    dom.clearPurchasedBtn.setAttribute('aria-label', `ניקוי פריטים שנקנו, ${checkedCount} מסומנים`);
      dom.clearPurchasedBtn.classList.toggle("hidden", checkedCount === 0 || !canEditList());
      renderShoppingListTabs();
    }

    async function handleToggleShoppingItemCheck(rowId, nextChecked) {
      const target = captureShoppingTarget();
      if (!target) return;
      const existing = state.shoppingItems.get(rowId);
      if (!existing) return;

      const previousChecked = existing.checked;
      existing.checked = nextChecked;

      const entry = shoppingRowDomMap.get(rowId);

      runWithViewTransition(() => {
        if (entry) applyRowVisualState(entry, existing);
        refreshShoppingListLayoutAndOrders();
      });

      try {
        const rowRef = doc(requireShoppingTarget(target), rowId);
        await executeFirestoreWrite(() => updateDoc(rowRef, { checked: nextChecked }));
        if (isCurrentShoppingTarget(target)) showSaveConfirmation(nextChecked ? "סומן כנקנה" : "הוחזר לרשימת הקנייה");
      } catch (err) {
        console.error("Failed to save checked state:", err);
        if (!isCurrentShoppingTarget(target)) return;
        existing.checked = previousChecked;
        runWithViewTransition(() => {
          if (entry) applyRowVisualState(entry, existing);
          refreshShoppingListLayoutAndOrders();
        });
        showGlobalError("שמירת הסימון נכשלה. בדוק חיבור ונסה שוב.", () =>
          handleToggleShoppingItemCheck(rowId, nextChecked)
        );
      }
    }

    async function handleInlineQuantityStep(rowId, delta) {
      const target = captureShoppingTarget();
      if (!target) return;
      const existing = state.shoppingItems.get(rowId);
      if (!existing) return;

      const previousQuantity = existing.quantity;
      const nextQuantity = stepQuantityValue(previousQuantity, delta);
      if (nextQuantity === previousQuantity) return;

      existing.quantity = nextQuantity;
      const entry = shoppingRowDomMap.get(rowId);
      if (entry) applyRowVisualState(entry, existing);

      try {
        const rowRef = doc(requireShoppingTarget(target), rowId);
        await executeFirestoreWrite(() => updateDoc(rowRef, { quantity: nextQuantity }));
        if (isCurrentShoppingTarget(target)) showSaveConfirmation("הכמות עודכנה");
      } catch (err) {
        console.error("Failed to update quantity:", err);
        if (!isCurrentShoppingTarget(target)) return;
        existing.quantity = previousQuantity;
        if (entry) applyRowVisualState(entry, existing);
        showGlobalError("עדכון הכמות נכשל. ניתן לנסות שוב.", () =>
          handleInlineQuantityStep(rowId, delta)
        );
      }
    }

    // ==================== CLEAR PURCHASED ITEMS (MANUAL CLEANUP) ====================

    /**
     * Manual cleanup: removes ONLY the rows that are checked at the moment the button
     * is tapped. Uses the shared confirm dialog; the deletion itself is one batch write.
     */
    function handleClearPurchasedItems() {
      const target = captureShoppingTarget();
      if (!target) return;
      const listName = target.list.name;
      const purchasedIds = [];
      for (const item of state.shoppingItems.values()) {
        if (item.checked) purchasedIds.push(item.id);
      }

      if (purchasedIds.length === 0) {
        showSaveConfirmation("אין פריטים שסומנו כנקנו");
        return;
      }

      dom.confirmDeleteTitle.textContent = target.id === DEFAULT_LIST_ID ? "ניקוי פריטים שנקנו" : `ניקוי פריטים שנקנו: ${listName}`;
      setCleanupConfirmation(dom, purchasedIds.length);
      dom.confirmDeleteErr.classList.add("hidden");

      state.pendingDeleteAction = async () => {
        if(purchasedIds.length>400)throw new Error('אפשר לנקות עד 400 פריטים בפעולה אחת.');
        const shoppingCol = requireShoppingTarget(target);
        await executeFirestoreWrite(()=>runTransaction(target.db,async transaction=>{
          const confirmedRows=await Promise.all(purchasedIds.map(id=>transaction.get(doc(shoppingCol,id))));
          requireShoppingTarget(target);
          if(confirmedRows.some(item=>item.exists()&&item.data()?.checked!==true))
            throw new Error('פריטים השתנו בזמן האישור. לא בוצע ניקוי.');
          confirmedRows.forEach((item,index)=>{if(item.exists())transaction.delete(doc(shoppingCol,purchasedIds[index]));});
        }));
        showSaveConfirmation("הפריטים שנקנו הוסרו מהרשימה");
      };
      openModalDialog(dom.confirmDeleteModal);
    }

    // ==================== SHARE SHOPPING LIST VIA CLIPBOARD EXPORT ====================

    async function copyTextToSystemClipboard(text) {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      // Fallback for older WebViews without the async Clipboard API
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.insetInlineStart = "-9999px";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      try {
        const ok = document.execCommand("copy");
        if (!ok) throw new Error("execCommand copy failed");
      } finally {
        helper.remove();
      }
    }

    async function handleShareShoppingList() {
      const target = captureShoppingTarget(false);
      if (!target) return;
      const shareText = buildShoppingListShareText(state.shoppingItems.values());
      if (!shareText) {
        showSaveConfirmation("אין פריטים שעדיין לא נקנו");
        return;
      }
      try {
        await copyTextToSystemClipboard(shareText);
        showSaveConfirmation("הרשימה הועתקה ללוח — אפשר להדביק ולשתף");
      } catch (err) {
        console.error("Clipboard copy failed:", err);
        if (isCurrentShoppingTarget(target)) showGlobalError("ההעתקה ללוח נכשלה. בדוק הרשאות דפדפן ונסה שוב.", handleShareShoppingList);
      }
    }

    // ==================== ADD / EDIT SHOPPING ITEM NATIVE <dialog> (TOP-ANCHORED) ====================

    function hideAutocompleteListbox() {
      state.activeSuggestionIdx = -1;
      dom.catalogSuggestionsBox.classList.add("hidden");
      dom.catalogSuggestionsBox.innerHTML = "";
      dom.itemNameInput.setAttribute("aria-expanded", "false");
      dom.itemNameInput.removeAttribute("aria-activedescendant");
    }

    function openAddShoppingModal(name = "") {
      state.editingShoppingTarget = captureShoppingTarget();
      if (!state.editingShoppingTarget) return;
      state.editingShoppingId = null;
      dom.shoppingFormTitle.textContent = state.activeListId === DEFAULT_LIST_ID ? "הוספת פריט לרשימה" : `הוספת פריט: ${activeShoppingListName()}`;
      dom.shoppingFormSubmitText.textContent = "הוספה לרשימה";
      dom.itemNameInput.value = name;
      dom.itemQtyInput.value = "1"; // Default quantity is always "1"
      dom.itemNoteInput.value = "";
      dom.itemNameValidationMsg.classList.add("hidden");
      dom.shoppingFormErrorBox.classList.add("hidden");
      hideAutocompleteListbox();
      openModalDialog(dom.shoppingFormModal);
      if (!name) setTimeout(() => { if (dom.shoppingFormModal.open) dom.itemNameInput.focus(); }, 50);
    }

    function openEditShoppingModal(rowId) {
      state.editingShoppingTarget = captureShoppingTarget();
      if (!state.editingShoppingTarget) return;
      const item = state.shoppingItems.get(rowId);
      if (!item) return;

      state.editingShoppingId = rowId;
      dom.shoppingFormTitle.textContent = state.activeListId === DEFAULT_LIST_ID ? "עריכת פריט ברשימה" : `עריכת פריט: ${activeShoppingListName()}`;
      dom.shoppingFormSubmitText.textContent = "שמירת שינויים";
      dom.itemNameInput.value = item.name;
      dom.itemQtyInput.value = item.quantity !== "" ? item.quantity : "1";
      dom.itemNoteInput.value = item.note || "";
      dom.itemNameValidationMsg.classList.add("hidden");
      dom.shoppingFormErrorBox.classList.add("hidden");
      hideAutocompleteListbox();
      openModalDialog(dom.shoppingFormModal);
      setTimeout(() => dom.itemNameInput.focus(), 50);
    }

    function closeShoppingModal() {
      hideAutocompleteListbox();
      closeModalDialog(dom.shoppingFormModal);
    }

    /**
     * Fills the item name from the selected catalog suggestion and keeps the form open
     * WITHOUT jumping focus to another input or shifting the top-anchored modal.
     */
    function selectCatalogSuggestion(prod) {
      dom.itemNameInput.value = prod.name;
      dom.itemNameValidationMsg.classList.add("hidden");
      hideAutocompleteListbox();
      dom.itemNameInput.blur();
    }

    function updateAutocompleteSuggestions() {
      const queryNorm = normalizeProductName(dom.itemNameInput.value);

      if (!queryNorm) {
        hideAutocompleteListbox();
        return;
      }

      const matches = Array.from(state.catalogProducts.values())
        .filter((prod) => prod.normalizedName.includes(queryNorm))
        .sort((a, b) => {
          const aStarts = a.normalizedName.startsWith(queryNorm) ? 0 : 1;
          const bStarts = b.normalizedName.startsWith(queryNorm) ? 0 : 1;
          if (aStarts !== bStarts) return aStarts - bStarts;
          return a.name.localeCompare(b.name, "he");
        })
        .slice(0, 12);

      if (matches.length === 0) {
        hideAutocompleteListbox();
        return;
      }

      state.activeSuggestionIdx = -1;
      dom.catalogSuggestionsBox.innerHTML = "";

      matches.forEach((prod, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = `catalog-opt-${idx}`;
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", "false");
        btn.className = "suggestion-item-btn";

        const nameSpan = document.createElement("span");
        nameSpan.className = "suggestion-name";
        nameSpan.textContent = prod.name;

        const catBadge = document.createElement("span");
        catBadge.className =
          "suggestion-cat-pill " +
          (prod.category ? "suggestion-cat-assigned" : "suggestion-cat-none");
        catBadge.textContent = prod.category || UNCATEGORIZED_LABEL;

        btn.append(nameSpan, catBadge);

        // Prevent unintended blur shift before click fires on mobile
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => selectCatalogSuggestion(prod));
        dom.catalogSuggestionsBox.appendChild(btn);
      });

      dom.catalogSuggestionsBox._currentMatches = matches;
      dom.catalogSuggestionsBox.classList.remove("hidden");
      dom.itemNameInput.setAttribute("aria-expanded", "true");
    }

    function handleSuggestionKeyboardNav(event) {
      if (dom.catalogSuggestionsBox.classList.contains("hidden")) return;
      const matches = dom.catalogSuggestionsBox._currentMatches || [];
      if (matches.length === 0) return;
      const options = Array.from(dom.catalogSuggestionsBox.querySelectorAll('[role="option"]'));

      if (event.key === "ArrowDown") {
        event.preventDefault();
        state.activeSuggestionIdx = (state.activeSuggestionIdx + 1) % matches.length;
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        state.activeSuggestionIdx =
          state.activeSuggestionIdx <= 0 ? matches.length - 1 : state.activeSuggestionIdx - 1;
      } else if (event.key === "Enter" && state.activeSuggestionIdx >= 0) {
        event.preventDefault();
        selectCatalogSuggestion(matches[state.activeSuggestionIdx]);
        return;
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        hideAutocompleteListbox();
        return;
      } else {
        return;
      }

      options.forEach((optEl, idx) => {
        const active = idx === state.activeSuggestionIdx;
        optEl.setAttribute("aria-selected", active ? "true" : "false");
        if (active) {
          dom.itemNameInput.setAttribute("aria-activedescendant", optEl.id);
          optEl.scrollIntoView({ block: "nearest" });
        }
      });
    }

    async function submitShoppingItemForm(event) {
      if (event) event.preventDefault();

      const cleanName = cleanDisplayText(dom.itemNameInput.value);
      const cleanQty = cleanDisplayText(dom.itemQtyInput.value);
      const cleanNote = cleanDisplayText(dom.itemNoteInput.value);

      if (!cleanName) {
        dom.itemNameValidationMsg.classList.remove("hidden");
        dom.itemNameInput.focus();
        return;
      }
      dom.itemNameValidationMsg.classList.add("hidden");
      dom.shoppingFormErrorBox.classList.add("hidden");

      dom.shoppingFormSubmitBtn.disabled = true;
      const originalBtnLabel = dom.shoppingFormSubmitText.textContent;
      dom.shoppingFormSubmitText.textContent = "שומר...";

      try {
        const shoppingCol = requireShoppingTarget(state.editingShoppingTarget);
        if (state.editingShoppingId) {
          const rowRef = doc(shoppingCol, state.editingShoppingId);
          await executeFirestoreWrite(() =>
            updateDoc(rowRef, {
              name: cleanName,
              quantity: cleanQty,
              note: cleanNote
            })
          );
          closeShoppingModal();
          showSaveConfirmation("הפריט עודכן בהצלחה");
        } else {
          const permanentId = generatePermanentId();
          const rowRef = doc(shoppingCol, permanentId);
          const payload = {
            id: permanentId,
            name: cleanName,
            quantity: cleanQty,
            note: cleanNote,
            checked: false,
            createdAt: Date.now()
          };
          await executeFirestoreWrite(() => setDoc(rowRef, payload));
          dom.itemNameInput.value = "";
          dom.itemQtyInput.value = "1";
          dom.itemNoteInput.value = "";
          closeShoppingModal();
          showSaveConfirmation("הפריט נוסף לרשימה");
        }
      } catch (err) {
        console.error("Save shopping item error:", err);
        dom.shoppingFormErrorText.textContent =
          err?.message || "השמירה נכשלה. התוכן שהקלדת נשמר בטופס — ניתן לנסות שוב.";
        dom.shoppingFormErrorBox.classList.remove("hidden");
      } finally {
        dom.shoppingFormSubmitBtn.disabled = false;
        dom.shoppingFormSubmitText.textContent = originalBtnLabel;
      }
    }

    // ==================== TAB 2: CATALOG, CATEGORY PICKLIST & ONE-TAP ADD TO CART ====================

    async function handleAddCatalogProductToCart(prod,choice) {
      const scope=choice?.scope,fresh=prod&&viewedCatalogProducts().get(prod.id);
      if(!fresh||fresh.name!==prod.name||!sameCatalogDestination(choice))return;
      const id=generatePermanentId(),payload={id,name:fresh.name,quantity:'1',note:'',checked:false,createdAt:Date.now()};
      try{
        await executeCatalogWrite(scope,()=>runTransaction(scope.db,async tx=>{
          if(!sameCatalogDestination(choice))throw Error('הרשימה השתנתה. לא נשמרו שינויים.');
          const listDoc=choice.id===DEFAULT_LIST_ID?null:doc(scope.db,LIST_GROUPS_COLLECTION,scope.shopping,'lists',choice.id);
          if(listDoc){
            const previous=await tx.get(listDoc);
            if(!previous.exists()||previous.data()?.deleted===true||cleanDisplayText(previous.data()?.name||'').slice(0,MAX_LIST_NAME)!==choice.name)
              throw Error('הרשימה השתנתה. לא נשמרו שינויים.');
          }
          if(!sameCatalogDestination(choice))throw Error('הרשימה השתנתה. לא נשמרו שינויים.');
          const items=listDoc?collection(listDoc,'items'):collection(scope.db,scope.shopping);
          tx.set(doc(items,id),payload);
        }));
        if(scope.current())showSaveConfirmation(`"${fresh.name}" נוסף לרשימה: ${choice.name}`);
      }catch(err){if(scope?.current())showGlobalError(err?.message||`לא ניתן להוסיף לרשימה: ${choice.name}.`);}
    }

    function openAddCatalogModal() {
      if(!viewedCatalogReady())return;
      editCatalogScope=visibleCatalog;state.editingCatalogId = null;
      dom.catalogFormTitle.textContent = "הוספת מוצר לקטלוג";
      dom.catalogFormSubmitText.textContent = "הוספה לקטלוג";
      dom.catalogNameInput.value = "";
      dom.catalogCategoryInput.value =
        state.selectedCatalogCategory !== ALL_CATEGORIES_VALUE &&
        state.selectedCatalogCategory !== UNCATEGORIZED_LABEL
          ? state.selectedCatalogCategory
          : "";
      dom.catalogDuplicateMsg.classList.add("hidden");
      dom.catalogFormErrorBox.classList.add("hidden");
      renderCategoryDatalistAndChips();
      openModalDialog(dom.catalogFormModal);
      setTimeout(() => dom.catalogNameInput.focus(), 50);
    }

    function openEditCatalogModal(productId) {
      if(!viewedCatalogReady())return;
      const prod = viewedCatalogProducts().get(productId);
      if (!prod) return;

      editCatalogScope=visibleCatalog;state.editingCatalogId = productId;
      dom.catalogFormTitle.textContent = "עריכת מוצר בקטלוג";
      dom.catalogFormSubmitText.textContent = "שמירת שינויים";
      dom.catalogNameInput.value = prod.name;
      dom.catalogCategoryInput.value = prod.category || "";
      dom.catalogDuplicateMsg.classList.add("hidden");
      dom.catalogFormErrorBox.classList.add("hidden");
      renderCategoryDatalistAndChips();
      openModalDialog(dom.catalogFormModal);
      setTimeout(() => dom.catalogNameInput.focus(), 50);
    }

    function closeCatalogModal() {
      closeModalDialog(dom.catalogFormModal);
    }

    function findCatalogProductByNormalizedName(normName, excludeId = null) {
      for (const prod of viewedCatalogProducts().values()) {
        if (excludeId && prod.id === excludeId) continue;
        if (prod.normalizedName === normName) return prod;
      }
      return null;
    }

    async function submitCatalogProductForm(event) {
      if (event) event.preventDefault();
      const scope=editCatalogScope;
      if(!viewedCatalogReady(scope)||dom.catalogFormSubmitBtn.disabled)return;

      const cleanName = cleanDisplayText(dom.catalogNameInput.value);
      let cleanCategory = cleanDisplayText(dom.catalogCategoryInput.value);
      if (cleanCategory === UNCATEGORIZED_LABEL) cleanCategory = "";

      if (!cleanName) {
        dom.catalogDuplicateMsg.textContent = "נא להזין את שם המוצר.";
        dom.catalogDuplicateMsg.classList.remove("hidden");
        dom.catalogNameInput.focus();
        return;
      }

      const normName = normalizeProductName(cleanName);
      const duplicate = findCatalogProductByNormalizedName(normName, state.editingCatalogId);
      if (duplicate) {
        dom.catalogDuplicateMsg.textContent = `המוצר "${duplicate.name}" כבר קיים בקטלוג (תחת "${duplicate.category || UNCATEGORIZED_LABEL}").`;
        dom.catalogDuplicateMsg.classList.remove("hidden");
        return;
      }

      dom.catalogDuplicateMsg.classList.add("hidden");
      dom.catalogFormErrorBox.classList.add("hidden");

      dom.catalogFormSubmitBtn.disabled = true;
      const origLabel = dom.catalogFormSubmitText.textContent;
      dom.catalogFormSubmitText.textContent = "שומר...";

      try {
        if (state.editingCatalogId) {
          const prodRef = doc(scope.db,scope.path,state.editingCatalogId);
          await executeCatalogWrite(scope,() =>
            updateDoc(prodRef, {
              name: cleanName,
              category: cleanCategory,
              normalizedName: normName,
              updatedAt: Date.now()
            })
          );
          if(!scope.current())return;
          closeCatalogModal();
          showSaveConfirmation("המוצר עודכן בקטלוג");
        } else {
          const permanentId = generatePermanentId();
          const prodRef = doc(scope.db,scope.path,permanentId);
          await executeCatalogWrite(scope,() =>
            setDoc(prodRef, {
              id: permanentId,
              name: cleanName,
              category: cleanCategory,
              normalizedName: normName,
              updatedAt: Date.now()
            })
          );
          if(!scope.current())return;
          closeCatalogModal();
          showSaveConfirmation("המוצר נוסף לקטלוג");
        }
      } catch (err) {
        if(!scope.current())return;
        console.error("Catalog save error:", err);
        dom.catalogFormErrorText.textContent =
          err?.message || "השמירה בקטלוג נכשלה. התוכן נשמר — ניתן לנסות שוב.";
        dom.catalogFormErrorBox.classList.remove("hidden");
      } finally {
        dom.catalogFormSubmitBtn.disabled = false;
        dom.catalogFormSubmitText.textContent = origLabel;
      }
    }

    // ==================== DELETION NATIVE <dialog> ====================

    function requestDeleteShoppingItem(rowId) {
      const target = captureShoppingTarget();
      if (!target) return;
      const item = state.shoppingItems.get(rowId);
      if (!item) return;

      dom.confirmDeleteTitle.textContent = "מחיקת שורה מרשימת הקניות";
      dom.confirmDeleteDesc.textContent = `למחוק את "${item.name}" מרשימת ${target.list.name}?`;
      dom.confirmDeleteErr.classList.add("hidden");
      state.pendingDeleteAction = async () => {
        const rowRef = doc(requireShoppingTarget(target), rowId);
        await executeFirestoreWrite(() => deleteDoc(rowRef));
        showSaveConfirmation("הפריט נמחק מהרשימה");
      };
      openModalDialog(dom.confirmDeleteModal);
    }

    function requestDeleteCatalogProduct(productId) {
      const scope=visibleCatalog;
      if(!viewedCatalogReady(scope))return;
      const prod = viewedCatalogProducts().get(productId);
      if (!prod) return;

      dom.confirmDeleteTitle.textContent = "הסרת מוצר מהקטלוג";
      dom.confirmDeleteDesc.textContent = `להסיר את "${prod.name}" מקטלוג המוצרים? המוצר יוסר מההצעות, אך שורות קיימות ברשימת הקניות לא יימחקו.`;
      dom.confirmDeleteErr.classList.add("hidden");
      state.pendingDeleteAction = async () => {
        const prodRef=doc(scope.db,scope.path,productId);
        await executeCatalogWrite(scope,()=>deleteDoc(prodRef));
        if(scope.current())showSaveConfirmation("הוסר מהקטלוג");
      };
      openModalDialog(dom.confirmDeleteModal);
    }

    async function executeConfirmedDelete() {
      if (!state.pendingDeleteAction || dom.confirmDeleteYesBtn.disabled) return;
      dom.confirmDeleteYesBtn.disabled = true;
      const cleanup = dom.confirmDeleteModal.dataset.purchasedCleanup === 'true';
      dom.confirmDeleteYesBtn.textContent = cleanup ? "מנקה…" : "מוחק...";
      dom.confirmDeleteErr.classList.add("hidden");

      try {
        await state.pendingDeleteAction();
        state.pendingDeleteAction = null;
        closeModalDialog(dom.confirmDeleteModal);
      } catch (err) {
        console.error("Delete failed:", err);
        dom.confirmDeleteErr.textContent = err?.message || (cleanup ? "הניקוי נכשל. נסה שוב." : "המחיקה נכשלה. נסה שוב.");
        dom.confirmDeleteErr.classList.remove("hidden");
      } finally {
        dom.confirmDeleteYesBtn.disabled = false;
        dom.confirmDeleteYesBtn.textContent = dom.confirmDeleteModal.open && cleanup ? "ניקוי" : "מחק";
      }
    }

    // ==================== BULK JSON / YAML IMPORT WITH scheduler.yield() & OVERWRITE ====================

    async function handleBulkFileSelected(file) {
      const scope=importCatalogScope??visibleCatalog;
      if(!file||!viewedCatalogReady(scope))return;

      try {
        const [text, { parseCatalogImport, prepareCatalogImportRecords, planCatalogImportWrites }] = await Promise.all([file.text(), import("./catalog/import.js")]);
        await yieldToMainThread();
        if (!scope.current()) return;

        const parsed = parseCatalogImport(text, file.name);

        await yieldToMainThread();
        const rawRecords = extractCatalogRecords(parsed);

        if (rawRecords.length === 0) {
          dom.bulkImportTitle.textContent = "לא נמצאו מוצרים בקובץ";
          dom.bulkImportStatusText.textContent =
            "הקובץ נקרא אך לא זוהו בו מוצרים עם שם וקטגוריה. בדוק את המבנה הנתמך למטה.";
          dom.bulkImportFormatHelp.classList.remove("hidden");
          dom.bulkImportRetryBtn.classList.add("hidden");
          openModalDialog(dom.bulkImportModal);
          return;
        }

        const preparation = prepareCatalogImportRecords(rawRecords);
        let step = preparation.next();
        while (!step.done) {
          await yieldToMainThread();
          step = preparation.next();
        }
        if (scope.current()) await persistBulkCatalogRecords(step.value, planCatalogImportWrites,scope);
      } catch (err) {
        if (!scope.current()) return;
        console.error("Bulk file parse error:", err);
        dom.bulkImportTitle.textContent = "שגיאה בקריאת הקובץ";
        dom.bulkImportStatusText.textContent = err?.message || "ודא שהקובץ בפורמט JSON או YAML תקין.";
        dom.bulkImportFormatHelp.classList.remove("hidden");
        dom.bulkImportRetryBtn.classList.add("hidden");
        openModalDialog(dom.bulkImportModal);
      } finally {
        dom.bulkFileInput.value = "";
      }
    }

    async function persistBulkCatalogRecords(records, planCatalogImportWrites,scope) {
      if(!viewedCatalogReady(scope))return;
      const { planned, addedCount, overwrittenCount } = planCatalogImportWrites(records, viewedCatalogProducts().values());
      const now = Date.now();
      const operations = planned.map(({ existingId, data }) => {
        const id = existingId || generatePermanentId();
        return { id, data: { id, ...data, updatedAt: now } };
      });

      try {
        const catalogCol=collection(scope.db,scope.path);
        const CHUNK_SIZE = 450;
        for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
          if (!viewedCatalogReady(scope)) return;
          const chunk = operations.slice(i, i + CHUNK_SIZE);
          await executeCatalogWrite(scope,() => {
            const batch = writeBatch(scope.db);
            for (const op of chunk) {
              batch.set(doc(catalogCol, op.id), op.data);
            }
            return batch.commit();
          });
          await yieldToMainThread();
        }

        if(!scope.current())return;
        state.pendingBulkRetryFn = null;
        showSaveConfirmation(`יובאו ${operations.length} מוצרים בהצלחה`);

        dom.bulkImportTitle.textContent = "הייבוא הושלם ונשמר בהצלחה";
        dom.bulkImportStatusText.textContent = `נוספו ${addedCount} מוצרים חדשים ועודכנו (נדרסו) ${overwrittenCount} מוצרים קיימים בקטלוג.`;
        dom.bulkImportFormatHelp.classList.add("hidden");
        dom.bulkImportRetryBtn.classList.add("hidden");
        openModalDialog(dom.bulkImportModal);
      } catch (err) {
        if(!scope.current())return;
        console.error("Bulk Firestore write failed:", err);
        // Only retry a definite rejection; an unavailable/timed-out commit may have landed.
        const rejected=['failed-precondition','permission-denied','invalid-argument'].includes(err?.code);
        state.pendingBulkRetryFn=rejected?()=>persistBulkCatalogRecords(records,planCatalogImportWrites,scope):null;
        dom.bulkImportTitle.textContent = "שמירת הייבוא במסד הנתונים נכשלה";
        dom.bulkImportStatusText.textContent =
          err?.message || 'לא ניתן לאמת שהייבוא נשמר. בדקו את הקטלוג לפני ניסיון נוסף.';
        dom.bulkImportFormatHelp.classList.add("hidden");
        dom.bulkImportRetryBtn.classList.toggle('hidden',!rejected);
        openModalDialog(dom.bulkImportModal);
      }
    }

    // ==================== PROJECT SETUP ====================

    function renderWorkspaceSwitch() {
      connectionManager?.refresh();
    }

    async function selectWorkspace(id, listId = null) {
      if (state.workspaceSwitching || state.pendingWorkspaceWrites || state.authBusy || id === state.workspaceProjectId) {
        renderWorkspaceSwitch();
        return;
      }
      try {
        const registry = readWorkspaceRegistry(window.localStorage);
        if (!registry.entries.some(entry => entry.config.projectId === id)) return;
        saveWorkspaceRegistry(window.localStorage, { ...registry, active: id });
        state.workspaceSwitching = true;
        state.workspaceRequestedList = isListId(listId) ? listId : null;
        switchTab("shopping", false);
        state.catalogFilterQuery = "";
        dom.catalogFilterInput.value = "";
        await connectToFirebase(id);
      } catch (_) {
        showGlobalError("לא ניתן לעבור לפרויקט הזה. החיבור הקיים לא השתנה.");
      } finally {
        state.workspaceSwitching = false;
        renderWorkspaceSwitch();
      }
    }

    function showFirebaseSetup(mode = state.activeConfig ? "edit" : "add") {
      const current = mode === "edit" ? state.activeConfig : null;
      const pending = mode === "link" ? state.pendingSetupConfig?.config : null;
      state.setupWorkspaceMode = mode;
      dom.fbConfigTextarea.value = pending || current ? JSON.stringify(pending || current, null, 2) : "";
      dom.fbConfigTextarea.readOnly = mode === "link";
      const metadata = mode==='link' ? state.pendingSetupConfig : mode==='edit' ? state.workspaces.find(entry=>entry.config.projectId===state.workspaceProjectId) : null;
      for (const [id,value] of [['fbWorkspaceLabel',metadata?.label],['fbNativeAppId',metadata?.native?.appId],['fbNativeApiKey',metadata?.native?.apiKey]]) {
        const input = document.getElementById(id); input.value = value ?? ''; input.readOnly=mode==='link';
      }
      dom.fbSetupErrorMsg.classList.add("hidden");
      dom.fbProjectConfigDetails.open = !current && !pending;
      dom.groceryWorkspaceSetupLink.classList.toggle("hidden", mode !== "add");
      dom.saveFirebaseSetupBtn.textContent = pending ? "הוסף פרויקט מהקישור" : mode === "add" ? "הוסף פרויקט" : "שמור הגדרות";
      const project = pending || current;
      if (project) {
        const suffix = document.createElement("bdi");
        suffix.className = "config-project-name";
        suffix.dir = "ltr";
        suffix.textContent = project.projectId;
        dom.fbConfigModeBadge.replaceChildren(pending ? "הפרויקט בקישור:" : "פרויקט פעיל:", suffix);
      } else {
        dom.fbConfigModeBadge.textContent = "פרויקט Firebase נוסף";
      }
      dom.fbSetupHelp.textContent = pending
        ? "הפרויקט יתווסף בלי להחליף את החיבורים הקיימים. בדקו את שם הפרויקט והתחברו בחשבון Google שקיבל גישה."
        : mode === "add"
          ? "הדביקו את הגדרת ה-Web של Firebase שלכם, או פתחו קישור הגדרה שקיבלתם עבור רשימה משותפת."
          : "כאן משנים רק את פרטי החיבור הפעיל. כדי לשמור פרויקט נוסף, חזרו להגדרות ובחרו הוספת פרויקט קניות.";
      dom.copyFirebaseSetupLinkBtn.classList.toggle("hidden", !current || mode !== "edit");
      openModalDialog(dom.firebaseSetupModal);
    }

    function buildFirebaseSetupLink() {
      if (!state.activeConfig) throw new Error("לא נמצא פרויקט פעיל.");
      const setup = encodeSetupWorkspace({ ...state.workspaces.find(entry=>entry.config.projectId===state.workspaceProjectId), config: state.activeConfig,
        collections: { shopping: state.shoppingCollectionName, catalog: state.catalogCollectionName } });
      const url = new URL(window.location.origin + window.location.pathname);
      url.hash = new URLSearchParams({ [FIREBASE_SETUP_FRAGMENT]: JSON.stringify(setup) });
      return url.href;
    }

    async function copyFirebaseSetupLink() {
      try {
        await copyTextToSystemClipboard(buildFirebaseSetupLink());
        showSaveConfirmation("קישור ההגדרה הועתק");
      } catch (err) {
        dom.fbSetupErrorMsg.textContent = err.message;
        dom.fbSetupErrorMsg.classList.remove("hidden");
      }
    }

    const ACCESS_VIEW_LABEL = "צפייה בלבד";
    const ACCESS_WRITE_LABEL = "צפייה ועריכה";
    const accessRoleLabel = (role) => role === "write" ? ACCESS_WRITE_LABEL : ACCESS_VIEW_LABEL;

    function recipientsForList(listId) {
      return Array.from(state.roster.entries()).filter(([email, { grant }]) => email !== normalizeMembershipEmail(state.authUser?.email) && roleForList(grant, listId));
    }

    const listAddSearch = installAddItemSearch({
      doc: document,
      scope: () => groceryView === 'list' && captureShoppingTarget() ? JSON.stringify([state.connectGeneration, state.workspaceProjectId, state.activeListId]) : null,
      products: () => canReadCatalog() ? state.catalogProducts.values() : [],
      open: openAddShoppingModal,
      onFocus: () => startCatalogSubscription(state.connectGeneration),
    });

    function renderShoppingAccess() {
      const listRole = roleForList(state.grant, state.activeListId);
      const owner = state.canInvite && state.lists.has(state.activeListId);
      const icon = dom.manageShoppingAccessBtn;
      icon.classList.toggle("hidden", !owner);
      const role = state.lists.has(state.activeListId) && listRole ? (canManageGrocery(state.grant) ? 'admin' : listRole) : null;
      paintListRole(dom.shoppingGuestRole, role);
      dom.shareShoppingListBtn.classList.toggle("shopping-copy-with-access", Boolean(role));
      dom.shareShoppingListBtn.querySelector(".copy-shopping-label").textContent = state.policyReady ? "העתק" : "שיתוף";
      dom.shareShoppingListBtn.querySelector("svg").classList.toggle("hidden", state.policyReady);
      dom.shareShoppingListBtn.querySelector(".shopping-clipboard-v2").classList.toggle("hidden", !state.policyReady);
      const count = owner && state.rosterReady ? recipientsForList(state.activeListId).length : 0;
      icon.classList.toggle("has-sharing", count > 0);
      const label = `ניהול גישה ל${activeShoppingListName()}${count ? `, משותפת עם ${count}` : ""}`;
      icon.setAttribute("aria-label", label);
      icon.title = label;
      listAddSearch.refresh();
      paintCatalogChrome();
    }

    function subscribeToRoster(ref, generation) {
      const rosterQuery = state.grant?.owner ? ref : query(ref, where("listCollection", "==", state.shoppingCollectionName));
      state.unsubscribeRoster = onSnapshot(rosterQuery, { includeMetadataChanges: true }, (snapshot) => {
        if (generation !== state.connectGeneration || (!snapshot.metadata.fromCache && snapshot.metadata.hasPendingWrites)) return;
        state.roster.clear();
        state.rosterReady = !snapshot.metadata.fromCache;
        if (state.rosterReady) snapshot.forEach((entry) => {
          const email = normalizeMembershipEmail(entry.id);
          const data = entry.data();
          if (!email || !["shared", "admin"].includes(data?.role)) return;
          const grant = resolveMembership(data, email, null, state.shoppingCollectionName, true);
          if (grant) state.roster.set(email, { grant });
        });
        renderShoppingListTabs();
        if (dom.groceryInviteDialog.open) renderInviteRoster();
      }, () => {
        if (generation !== state.connectGeneration) return;
        state.roster.clear();
        state.rosterReady = false;
        renderShoppingListTabs();
        if (dom.groceryInviteDialog.open) renderInviteRoster();
      });
    }

    const ROSTER_ICON_PATHS = {
      view: '<path d="M2 12s3-6 10-6 10 6 10 6-3 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
      write: '<path d="m4 16-1 5 5-1L21 7l-4-4L4 16Zm11-11 4 4"/>',
      none: '<path d="m6 6 12 12M18 6 6 18"/>',
      save: '<path d="m4 12 5 5L20 6"/>',
    };

    function decorateGroceryRoleControl(element, icon, name, pressed) {
      element.className = "grocery-invite-role-icon";
      element.dataset.accessIcon = icon;
      element.title = name;
      element.setAttribute("aria-label", name);
      if (typeof pressed === "boolean") element.setAttribute("aria-pressed", String(pressed));
      element.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ROSTER_ICON_PATHS[icon]}</svg>`;
      return element;
    }

    function setNewInviteAccess(role) {
      state.inviteNewAccess = role;
      dom.groceryInvitePencil.setAttribute("aria-pressed", String(role === "write"));
    }

    function appendRosterAvatar(row, email) {
      const name = row.querySelector('bdi');
      const identity = document.createElement('span');
      identity.className = 'grocery-person-identity';
      name.replaceWith(identity);
      identity.append(createGroceryAvatar(document, email), name);
    }

    function renderInviteRoster() {
      const listId = state.inviteListId;
      const roster = dom.groceryInviteRoster;
      const focused = roster.contains(document.activeElement) ? document.activeElement.dataset : {};
      const inactiveOpen = Boolean(roster.querySelector(".grocery-invite-inactive")?.open);
      dom.groceryInviteTitle.textContent = `ניהול גישה ל־${state.lists.get(listId)?.name || "רשימה"}`;
      roster.replaceChildren();
      if (!state.rosterReady) {
        roster.textContent = "לא ניתן לאמת את רשימת המשתמשים כרגע.";
        return;
      }
      const recipients = [...state.roster].filter(([email]) => email !== normalizeMembershipEmail(state.authUser?.email)).sort(([a], [b]) =>
        Number(b === state.recentlySharedEmail) - Number(a === state.recentlySharedEmail) || a.localeCompare(b));
      const active = recipients.filter(([, { grant }]) => roleForList(grant, listId));
      const inactive = recipients.filter(([, { grant }]) => !roleForList(grant, listId));
      if (!active.length) roster.textContent = "הרשימה לא משותפת.";
      for (const [email, { grant }] of active) roster.append(createInviteRecipientRow(email, grant, listId));
      if (inactive.length) {
        const group = document.createElement("details");
        group.className = "grocery-invite-inactive";
        group.open = inactiveOpen;
        const heading = document.createElement("summary");
        heading.textContent = `ללא גישה לרשימה זו (${inactive.length})`;
        group.append(heading);
        for (const [email, { grant }] of inactive) group.append(createInviteRecipientRow(email, grant, listId));
        roster.append(group);
      }
      if (focused.recipientEmail) {
        const restored = [...roster.querySelectorAll("button")].find(button =>
          button.dataset.recipientEmail === focused.recipientEmail && button.dataset.recipientAction === focused.recipientAction);
        (restored || dom.closeGroceryInviteBtn).focus({ preventScroll: true });
      }
    }

    function createInviteRecipientRow(email, grant, listId) {
      const role = roleForList(grant, listId);
      const row = document.createElement("div");
      row.className = "grocery-invite-recipient";
      row.dataset.memberStatus = memberStatus(grant);
      const label = document.createElement("bdi");
      label.dir = "ltr";
      const separator = email.lastIndexOf("@") + 1;
      label.append(document.createTextNode(email.slice(0, separator)), document.createElement("wbr"), document.createTextNode(email.slice(separator)));
      row.append(label);
      if (role) appendRosterAvatar(row, email);
      if (grant.admin) {
        const badge = document.createElement("span");
        badge.textContent = "מנהל";
        row.append(badge);
      } else if (role) {
        const group = document.createElement("div");
        group.className = "grocery-invite-recipient-icons";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", `רמת גישה עבור ${email}`);
        const view = document.createElement("span");
        view.setAttribute("role", "img");
        decorateGroceryRoleControl(view, "view", "צפייה כלולה תמיד");
        const pencil = decorateGroceryRoleControl(document.createElement("button"), "write", "הרשאת עריכה", role === "write");
        const clear = decorateGroceryRoleControl(document.createElement("button"), "none", "הסרת הגישה לרשימה");
        for (const [button, action, target] of [[pencil, "write", role === "write" ? "view" : "write"], [clear, "none", "none"]]) {
          button.type = "button";
          button.dataset.recipientEmail = email;
          button.dataset.recipientAction = action;
          button.setAttribute("aria-disabled", String(dom.groceryInviteSubmitBtn.disabled));
          button.addEventListener("click", () => {
            if (!dom.groceryInviteSubmitBtn.disabled) changeGroceryRosterAccess(email, listId, target);
          });
        }
        group.append(view, pencil, clear);
        row.append(group);
      }
      return row;
    }

    function syncConnectionAdmin(id) {
      if(activeAdmin?.id===id&&dom.groceryAdminsDialog.open){
        if(!activeAdmin.current()) closeModalDialog(dom.groceryAdminsDialog);
        else renderGroceryAdmins();
      }
      connectionManager?.refresh();
    }

    function renderGroceryAdmins() {
      const context=activeAdmin, roster=dom.groceryAdminsRoster;
      roster.replaceChildren();
      dom.groceryAdminSave.disabled=!context?.ready||context.busy;
      dom.groceryAdminEmail.disabled=!context?.ready||context.busy;
      if(!context?.ready){roster.textContent='לא ניתן לאמת את רשימת המנהלים כרגע.';return;}
      const admins=[...context.entries].filter(([, {grant}])=>grant.admin).sort(([a],[b])=>a.localeCompare(b));
      if(!admins.length)roster.textContent='אין מנהלים נוספים.';
      for(const [email] of admins){
        const row=document.createElement('div'),name=document.createElement('bdi');
        row.className='grocery-admin-row';name.dir='ltr';name.textContent=email;name.title=email;
        row.append(name);
        row.append(createGroceryAdminRemoveButton(document,email,()=>changeGroceryAdmin(email,false),context.busy));
        appendRosterAvatar(row,email);roster.append(row);
      }
    }

    function openGroceryAdmins(id) {
      const context=householdWatches.get(id)?.admin;
      if(!connectionManager?.isOpen()||!context?.current()||context.busy||dom.groceryAdminsDialog.open)return;
      activeAdmin=context;
      document.getElementById('groceryAdminsProject').textContent=`פרויקט: ${context.label}`;
      dom.groceryAdminsStatus.textContent='';dom.groceryAdminsForm.reset();renderGroceryAdmins();openModalDialog(dom.groceryAdminsDialog);
    }

    async function changeGroceryAdmin(input,enabled) {
      const context=activeAdmin, email=normalizeMembershipEmail(input);
      const visible=()=>dom.groceryAdminsDialog.open&&activeAdmin===context;
      if(!context?.current()||!visible()||!context.ready||context.busy)return;
      const {sdk,db,members,namespace}=context;
      const expected=context.entries.get(email)?.grant??null;
      if(!email||(enabled&&email===context.email)){dom.groceryAdminsStatus.textContent='יש להזין כתובת של חשבון Google אחר.';return;}
      if(enabled===Boolean(expected?.admin)){dom.groceryAdminsStatus.textContent=enabled?'לחשבון כבר יש הרשאת מנהל.':'לא נמצאה הרשאת מנהל לחשבון.';return;}
      const warning=enabled?`למנות את ${email} למנהל בפרויקט ${context.label}? לחשבון תהיה גישה גם לרשימות חדשות, לקטלוג ולניהול השיתוף.`
        :`להסיר את הרשאת המנהל של ${email} בפרויקט ${context.label}? רק הרשאות שניתנו לרשימות מסוימות יישארו.`;
      if(!confirm(warning)||!context.current()||!visible())return;
      context.busy=true;renderGroceryAdmins();dom.groceryAdminsStatus.textContent='שומר הרשאה…';
      try{
        await sdk.runTransaction(db,async tx=>{
          if(!context.current()||!visible())throw Error('changed');
          const ref=sdk.doc(members,email),result=await tx.get(ref);
          const grant=result.exists()?resolveMembership(result.data(),email,null,namespace,true):null;
          if(!context.current()||!visible()||(result.exists()&&!grant)||JSON.stringify(grant)!==JSON.stringify(expected))throw Error('changed');
          tx.set(ref,preserveRvAccess(changeAdminGrant({email,listCollection:namespace,grant,enabled}),result.data()));
        });
        if(context.current()&&visible()){if(enabled)dom.groceryAdminEmail.value='';dom.groceryAdminsStatus.textContent='הרשאת המנהל עודכנה.';}
      }catch{if(context.current()&&visible())dom.groceryAdminsStatus.textContent='לא ניתן לעדכן את ההרשאה. בדקו שאין התנגשות עם חשבון קיים ונסו שוב.';}
      finally{context.busy=false;if(context.current()&&visible()){renderGroceryAdmins();(enabled?dom.groceryAdminEmail:dom.closeGroceryAdminsBtn).focus({preventScroll:true});}}
    }

    function resetInviteResult() {
      state.inviteReady = false;
      dom.groceryInviteCopyBtn.classList.add("hidden");
      dom.groceryInviteStatus.textContent = "";
    }

    function setInviteBusy(busy) {
      dom.groceryInviteSubmitBtn.disabled = busy;
      dom.groceryInviteEmail.disabled = busy;
      dom.groceryInvitePencil.disabled = busy;
      for (const button of dom.groceryInviteRoster.querySelectorAll("button")) button.setAttribute("aria-disabled", String(busy));
    }

    function openGroceryInvite() {
      if (!state.canInvite || state.accessState !== "allowed" || !state.lists.has(state.activeListId)) return;
      ++state.inviteDialogRevision;
      state.inviteListId = state.activeListId;
      dom.groceryInviteForm.reset();
      state.recentlySharedEmail = null;
      setNewInviteAccess("view");
      setInviteBusy(false);
      resetInviteResult();
      dom.groceryInviteRoster.replaceChildren();
      renderInviteRoster();
      openModalDialog(dom.groceryInviteDialog);
    }

    function inviteContext() {
      const db = state.db;
      const generation = state.connectGeneration;
      const revision = state.inviteDialogRevision;
      return { db, current: () => state.canInvite && state.db === db && state.connectGeneration === generation,
        visible: () => dom.groceryInviteDialog.open && state.inviteDialogRevision === revision };
    }

    async function addGroceryMember(event) {
      event.preventDefault();
      const email = normalizeMembershipEmail(dom.groceryInviteEmail.value);
      if (!email || email === normalizeMembershipEmail(state.authUser?.email)) {
        dom.groceryInviteStatus.textContent = "יש להזין כתובת של חשבון Google אחר.";
        return;
      }
      const access = state.inviteNewAccess;
      const listId = state.inviteListId;
      const { db, current, visible } = inviteContext();
      const expected = state.roster.get(email)?.grant ?? null;
      if (expected?.admin) {
        dom.groceryInviteStatus.textContent = "לחשבון כבר יש הרשאת מנהל.";
        return;
      }
      if (!db || !current() || !state.rosterReady || state.listDirectoryState !== "ready") {
        dom.groceryInviteStatus.textContent = "יש להמתין לסנכרון הרשימות וההרשאות.";
        return;
      }
      if (!state.lists.has(listId)) {
        dom.groceryInviteStatus.textContent = "הרשימה אינה זמינה עוד.";
        return;
      }
      resetInviteResult();
      setInviteBusy(true);
      dom.groceryInviteStatus.textContent = "שומר הרשאה…";
      try {
        buildFirebaseSetupLink();
        const listCollection = state.shoppingCollectionName;
        const ref = doc(db, GROCERY_MEMBERS_COLLECTION, email);
        await executeFirestoreWrite(() => runTransaction(db, async (transaction) => {
          const result = await transaction.get(ref);
          if (!current()) throw new Error("connection");
          const previous = result.exists() ? resolveMembership(result.data(), email, null, listCollection, true) : null;
          if ((result.exists() && !previous) || JSON.stringify(previous) !== JSON.stringify(expected)) throw new Error("changed");
          transaction.set(ref, preserveRvAccess(changeListGrant({ email, listCollection, listId, role: access, grant: previous }), result.data()));
          if (state.attributionReady && typeof serverTimestamp === 'function') {
            const actor=state.authUser;
            const initial=actor?.email?.toLowerCase().match(/^[a-zא-ת]/)?.[0] || '';
            transaction.set(doc(ref,'share_attribution',listId),{actor:actor.uid,initial,sharedAt:serverTimestamp()});
          }
        }));
        if (!current() || !visible()) return;
        state.inviteReady = true;
        state.recentlySharedEmail = email;
        dom.groceryInviteEmail.value = "";
        setNewInviteAccess("view");
        renderInviteRoster();
        dom.groceryInviteStatus.textContent = "הגישה נשמרה. אפשר להעתיק את קישור ההגדרה ולשלוח אותו.";
        dom.groceryInviteCopyBtn.classList.remove("hidden");
      } catch (error) {
        if (current() && visible()) dom.groceryInviteStatus.textContent = error?.message === "changed"
          ? "הגישה השתנתה או שייכת להגדרת קניות אחרת. יש לבדוק את ההרשאה ולנסות שוב."
          : "לא ניתן לאשר שההרשאה נשמרה. בדוק סנכרון ונסה שוב.";
      } finally {
        if (visible()) setInviteBusy(false);
      }
    }

    async function changeGroceryRosterAccess(email, listId, action) {
      const { db, current, visible } = inviteContext();
      const entry = state.roster.get(email);
      if (listId !== state.inviteListId || !entry || entry.grant.admin || !db || !current() || !state.rosterReady || !state.lists.has(listId)) return;
      if ((roleForList(entry.grant, listId) || "none") === action) return;
      await writeGroceryRosterChange({ email, entry, db, current, visible,
        build: (listCollection, grant) => changeListGrant({ email, listCollection, grant, listId, role: action }),
      });
    }

    async function writeGroceryRosterChange({ email, entry, db, current, visible, build }) {
      resetInviteResult();
      setInviteBusy(true);
      dom.groceryInviteStatus.textContent = "שומר הרשאה…";
      try {
        const listCollection = state.shoppingCollectionName;
        const ref = doc(db, GROCERY_MEMBERS_COLLECTION, email);
        await executeFirestoreWrite(() => runTransaction(db, async (transaction) => {
          const result = await transaction.get(ref);
          const grant = resolveMembership(result.data(), email, null, listCollection, true);
          if (!current() || JSON.stringify(grant) !== JSON.stringify(entry.grant)) throw new Error("changed");
          transaction.set(ref, preserveRvAccess(build(listCollection, grant), result.data()));
        }));
        if (current() && visible()) dom.groceryInviteStatus.textContent = "הגישה עודכנה.";
      } catch (_) {
        if (current() && visible()) dom.groceryInviteStatus.textContent = "לא ניתן לאשר שהגישה עודכנה. בדוק סנכרון ונסה שוב.";
      } finally {
        if (visible()) setInviteBusy(false);
      }
    }

    async function copyGroceryInviteLink() {
      if (!state.canInvite || !state.inviteReady) return;
      try {
        await copyTextToSystemClipboard(buildFirebaseSetupLink());
        dom.groceryInviteStatus.textContent = "הקישור הועתק. שלח אותו לאדם שהוספת.";
      } catch (_) {
        dom.groceryInviteStatus.textContent = "לא ניתן להעתיק את הקישור כרגע.";
      }
    }

    // ==================== TWO-TAB NAVIGATION WITH VIEW TRANSITIONS ====================

    function switchTab(targetTab, animate = true) {
      if(targetTab==='catalog'&&state.grant&&!canReadCatalog())return;
      const next=targetTab==='catalog'?'catalog':'overview';
      if(animate&&groceryView!==next)runWithViewTransition(()=>navigateGrocery(next,true));
      else navigateGrocery(next,animate);
    }

    // ==================== EVENT BINDINGS ====================

    function bindEvents() {
      for (const event of ["online", "offline"]) window.addEventListener(event,reconcileHouseholdWatches);
      document.addEventListener("visibilitychange",reconcileHouseholdWatches);
      dom.themeToggleBtn.addEventListener("click", theme.cycle);
      dom.openSettingsDrawerBtn.addEventListener("click", () => {
        openModalDialog(dom.settingsDrawer);
        dom.openSettingsDrawerBtn.setAttribute("aria-expanded", "true");
        renderAuthUi();
      });
      const closeSettingsDrawer = () => {
        closeModalDialog(dom.settingsDrawer);
        dom.openSettingsDrawerBtn.setAttribute("aria-expanded", "false");
      };
      dom.settingsDrawer.addEventListener("close", () => {
        renderAuthUi();
        dom.openSettingsDrawerBtn.setAttribute("aria-expanded", "false");
      });
      dom.closeSettingsDrawerBtn.addEventListener("click", closeSettingsDrawer);
      dom.settingsDrawer.addEventListener("click", (event) => {
        if (event.target !== dom.settingsDrawer) return;
        const bounds = dom.settingsDrawer.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) closeSettingsDrawer();
      });
      dom.retryDrawerSyncBtn.addEventListener("click", () => connectToFirebase());

      dom.navTabShoppingBtn.addEventListener("click", () => {closeSettingsDrawer();switchTab("shopping",true);});
      document.getElementById("groceryBackBtn").addEventListener("click",()=>{navigateGrocery("overview",true);focusMainList(cloudListKey(state.workspaceProjectId,state.activeListId));});
      dom.navTabCatalogBtn.addEventListener("click", () => {closeSettingsDrawer();hideGlobalError();catalogSpaces.open();});

      dom.globalRetryBtn.addEventListener("click", () => {
        if (typeof state.pendingRetryFn === "function") {
          const fn = state.pendingRetryFn;
          hideGlobalError();
          fn();
        }
      });
      dom.globalDismissErrBtn.addEventListener("click", hideGlobalError);

      // Shopping Form Dialog (Top-anchored + protected from accidental backdrop tap when keyboard closes)

      dom.newShoppingListBtn.addEventListener("click", openNewShoppingList);
      dom.retryShoppingListsBtn.addEventListener("click", () => subscribeToListDirectory());
      dom.cancelNewShoppingListBtn.addEventListener("click", () => closeModalDialog(dom.newShoppingListDialog));
      dom.newShoppingListForm.addEventListener("submit", createShoppingList);
      attachDialogLightDismissFallback(dom.newShoppingListDialog);
      dom.clearPurchasedBtn.addEventListener("click", handleClearPurchasedItems);
      dom.shareShoppingListBtn.addEventListener("click", handleShareShoppingList);

      dom.closeShoppingFormBtn.addEventListener("click", closeShoppingModal);

      dom.itemNameInput.addEventListener("input", () => {
        dom.itemNameValidationMsg.classList.add("hidden");
        updateAutocompleteSuggestions();
      });
      dom.itemNameInput.addEventListener("focus", () => {
        if (dom.itemNameInput.value.trim()) updateAutocompleteSuggestions();
      });
      dom.itemNameInput.addEventListener("keydown", handleSuggestionKeyboardNav);

      // Prevent +/- buttons from stealing focus or shifting keyboard state
      dom.formQtyPlusBtn.addEventListener("mousedown", (e) => e.preventDefault());
      dom.formQtyMinusBtn.addEventListener("mousedown", (e) => e.preventDefault());

      dom.formQtyPlusBtn.addEventListener("click", () => {
        dom.itemQtyInput.value = stepQuantityValue(dom.itemQtyInput.value, 1);
      });
      dom.formQtyMinusBtn.addEventListener("click", () => {
        dom.itemQtyInput.value = stepQuantityValue(dom.itemQtyInput.value, -1);
      });

      dom.shoppingItemForm.addEventListener("submit", submitShoppingItemForm);
      dom.shoppingFormRetryBtn.addEventListener("click", () => submitShoppingItemForm());

      dom.shoppingFormModal.addEventListener("click", (event) => {
        if (
          event.target !== dom.itemNameInput &&
          !dom.catalogSuggestionsBox.contains(event.target)
        ) {
          hideAutocompleteListbox();
        }
      });

      // Catalog Form, Category Picklist & Search Listeners
      dom.openAddCatalogProductBtn.addEventListener("click", openAddCatalogModal);
      dom.closeCatalogFormBtn.addEventListener("click", closeCatalogModal);

      dom.catalogNameInput.addEventListener("input", () => {
        dom.catalogDuplicateMsg.classList.add("hidden");
      });
      dom.catalogProductForm.addEventListener("submit", submitCatalogProductForm);
      dom.catalogFormRetryBtn.addEventListener("click", () => submitCatalogProductForm());

      dom.catalogCategorySelect.addEventListener("change", () => {
        state.selectedCatalogCategory = dom.catalogCategorySelect.value;
        renderCatalogView();
      });

      dom.catalogFilterInput.addEventListener("input", () => {
        state.catalogFilterQuery = dom.catalogFilterInput.value;
        renderCatalogView();
      });

      // Bulk JSON / YAML Upload Listeners
      dom.openBulkUploadBtn.addEventListener("click", () => { if(viewedCatalogReady()){importCatalogScope=visibleCatalog;dom.bulkFileInput.click();} });
      dom.bulkFileInput.addEventListener("change", (event) => {
        const file = event.target.files?.[0];
        if (file) handleBulkFileSelected(file);
      });
      dom.bulkImportCloseBtn.addEventListener("click", () => closeModalDialog(dom.bulkImportModal));
      dom.bulkImportTopCloseBtn.addEventListener("click", () => closeModalDialog(dom.bulkImportModal));
      attachDialogLightDismissFallback(dom.bulkImportModal);
      dom.bulkImportRetryBtn.addEventListener("click", () => {
        if (typeof state.pendingBulkRetryFn === "function") {
          closeModalDialog(dom.bulkImportModal);
          state.pendingBulkRetryFn();
        }
      });

      // Confirm Delete Dialog Listeners
      document.getElementById("deleteShoppingListBtn").addEventListener("click",()=>requestDeleteShoppingList());
      dom.confirmDeleteYesBtn.addEventListener("click", executeConfirmedDelete);
  dom.confirmDeleteModal.addEventListener('close', () => {
    if (dom.confirmDeleteModal.open) return;
    delete dom.confirmDeleteModal.dataset.purchasedCleanup;
    dom.confirmDeleteYesBtn.textContent = 'מחק';
    state.pendingDeleteAction = null;
  });
      dom.confirmDeleteCancelBtn.addEventListener("click", () => {
        state.pendingDeleteAction = null;
        closeModalDialog(dom.confirmDeleteModal);
      });
      attachDialogLightDismissFallback(dom.confirmDeleteModal, () => {
        state.pendingDeleteAction = null;
        closeModalDialog(dom.confirmDeleteModal);
      });

      dom.googleAuthBtn.addEventListener("click", () => {
        if (state.authStage === "unconfigured" || state.authStage === "config-error") closeSettingsDrawer();
        handleGoogleAuthClick();
      });
      dom.familyConnectionBtn.addEventListener("click", () => handleGoogleAuthClick());
      dom.manageShoppingAccessBtn.addEventListener("click", openGroceryInvite);
      dom.closeGroceryInviteBtn.addEventListener("click", () => closeModalDialog(dom.groceryInviteDialog));
      dom.groceryInviteDialog.addEventListener("close", () => { state.inviteReady = false; });
      decorateGroceryRoleControl(dom.groceryInviteBaseline, "view", "צפייה כלולה תמיד");
      decorateGroceryRoleControl(dom.groceryInvitePencil, "write", "הרשאת עריכה", false);
      decorateGroceryRoleControl(dom.groceryInviteSubmitBtn, "save", "שיתוף ושמירת גישה");
      dom.groceryInvitePencil.addEventListener("click", () => {
        resetInviteResult();
        setNewInviteAccess(state.inviteNewAccess === "write" ? "view" : "write");
      });
      dom.groceryInviteForm.addEventListener("input", resetInviteResult);
      dom.groceryInviteForm.addEventListener("submit", addGroceryMember);
      dom.groceryInviteCopyBtn.addEventListener("click", copyGroceryInviteLink);
      attachDialogLightDismissFallback(dom.groceryInviteDialog);
      decorateGroceryRoleControl(dom.groceryAdminSave, "save", "מינוי למנהל");
      dom.closeGroceryAdminsBtn.addEventListener("click", () => closeModalDialog(dom.groceryAdminsDialog));
      dom.groceryAdminsForm.addEventListener("submit", event => { event.preventDefault(); changeGroceryAdmin(dom.groceryAdminEmail.value, true); });
      dom.groceryAdminsDialog.addEventListener('close',()=>{const id=activeAdmin?.id;activeAdmin=null;if(id)connectionManager?.focusAdmins(id);});
      attachDialogLightDismissFallback(dom.groceryAdminsDialog);
      const homeInvite = document.getElementById('groceryHomeInviteDialog');
      const homeInviteInput = document.getElementById('groceryHomeInviteUrl');
      const homeInviteError = document.getElementById('groceryHomeInviteError');
      for (const id of ['groceryHomeInviteBtn', 'groceryDrawerHomeInviteBtn']) {
        document.getElementById(id).addEventListener('click', () => {
          if (dom.settingsDrawer.open) closeModalDialog(dom.settingsDrawer);
          openModalDialog(homeInvite);
        });
      }
      homeInvite.addEventListener('close', () => {
        homeInviteInput.value = '';
        homeInviteError.hidden = true;
      });
      homeInviteInput.addEventListener('input', () => { homeInviteError.hidden = true; });
      document.getElementById('closeGroceryHomeInviteBtn').addEventListener('click', () => closeModalDialog(homeInvite));
      attachDialogLightDismissFallback(homeInvite);
      document.getElementById('groceryHomeInviteForm').addEventListener('submit', event => {
        event.preventDefault();
        try {
          const encoded = invitedWorkspacePayload(homeInviteInput.value, window.location.href, FIREBASE_SETUP_FRAGMENT);
          // Reuse the same reviewed setup screen as a direct invitation link.
          openSetupInvite(encoded);
          closeModalDialog(homeInvite);
        } catch (_) {
          homeInviteError.textContent = 'זה לא קישור הזמנה תקין למכולת. העתיקו את הקישור המקורי במלואו ונסו שוב.';
          homeInviteError.hidden = false;
          homeInviteInput.focus();
        }
      });
      connectionManager=installConnectionManager({
        trigger:document.getElementById('manageGroceryConnectionsBtn'),drawer:dom.settingsDrawer,enter:dom.openSettingsDrawerBtn,
        guideUrl:new URL('./setup.html',location.href).href,
        storage:'החיבורים נשמרים בדפדפן. הרשימות נשמרות ב-Firebase.',
        onOpen:()=>{reconcileHouseholdWatches();for(const watch of householdWatches.values())watch.refreshAdmins?.(true);},
        onClose:()=>{if(dom.groceryAdminsDialog.open)closeModalDialog(dom.groceryAdminsDialog);for(const watch of householdWatches.values())watch.refreshAdmins?.(false);reconcileHouseholdWatches();},
        onAdmins:openGroceryAdmins,adminDialogId:'groceryAdminsDialog',
        rows:()=>state.workspaces.map(entry=>{
          const id=entry.config.projectId,active=id===state.workspaceProjectId,watch=householdWatches.get(id);
          const account=active?googleAccount(state.authUser):watch?.account;
          const grant=active?state.grant:watch?.grant;
          const ready=active?['signed-in','signed-out'].includes(state.authStage):watch?.discovered;
          const valid=Boolean(account&&grant&&navigator.onLine&&document.visibilityState==='visible');
          const lists=valid?householdRows.filter(row=>row.projectId===id&&row.accountKey===account.uid):[];
          const activeCount=state.listDirectoryState==='ready'?[...state.lists.keys()].filter(listId=>roleForList(grant,listId)).length:null;
          return {id,label:entry.label,email:account?.email,connected:Boolean(account),own:valid&&grant.owner===true,shared:valid&&!grant.owner,
            count:valid?(active?activeCount:watch?.listCount):null,lists,manageAdmins:watch?.admin?.current()===true,
            adminCount:watch?.admin?.ready?[...watch.admin.entries.values()].filter(x=>x.grant.admin).length:null,
            action:account?'logout':ready?'login':null,disabled:state.authBusy||state.workspaceSwitching||state.pendingWorkspaceWrites>0};
        }),
        onConnection:async(id,connect,{sharePhoto,onPhotoError})=>{
          if(state.authBusy||state.workspaceSwitching||state.pendingWorkspaceWrites)return false;
          const entry=state.workspaces.find(item=>item.config.projectId===id);
          if(!entry)return false;
          const pending=workspaceClient(entry);
          const {auth}=pending instanceof Promise ? await pending : pending;
          if(Boolean(googleAccount(auth.currentUser))===connect)return true;
          if(!connect){await signOut(auth);return !googleAccount(auth.currentUser);}
          const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
          try{
            const result=await signInWithPopup(auth,provider,browserPopupRedirectResolver);
            try{await saveSharePhotoChoice(auth,entry.config,result.user,sharePhoto,()=>state.workspaces.includes(entry)&&workspaceClients.get(id)?.ready===pending);}
            catch(error){if(sharePhoto)onPhotoError(error?.message||'לא ניתן לשמור את הבחירה לגבי תמונת Google.');}
            return Boolean(googleAccount(result.user));
          }
          catch(error){if(['auth/popup-closed-by-user','auth/cancelled-popup-request'].includes(error?.code))return true;throw error;}
        },
        onAdd:async(mode,value)=>{
          if(state.authBusy||state.workspaceSwitching||state.pendingWorkspaceWrites)throw Error('המתינו לסיום הפעולה ונסו שוב.');
          let parsed;
          if(mode==='link'){
            try{parsed=decodeSetupWorkspace(JSON.parse(invitedWorkspacePayload(value,location.href,FIREBASE_SETUP_FRAGMENT)));}
            catch{throw Error('זה לא קישור הזמנה תקין למכולת. הדביקו את הקישור המקורי.');}
          }else{
            if(/private[\s_-]*key|refresh[\s_-]*token|client[\s_-]*secret|password/i.test(value))throw Error('הדביקו רק תצורת Web, בלי סיסמה או מפתח פרטי.');
            parsed=decodeSetupWorkspace(parseFirebaseConfigInput(value));
          }
          const registry=readWorkspaceRegistry(window.localStorage);
          if(!registry.entries.some(item=>item.config.projectId===parsed.config.projectId)&&registry.entries.length>=MAX_HOUSEHOLDS)throw Error('אפשר לחבר עד שמונה משקי בית.');
          const next=upsertWorkspace(registry,{...parsed,source:mode==='link'?'link':'manual'});
          if(registry.active)next.active=registry.active;
          saveWorkspaceRegistry(window.localStorage,next);state.workspaces=next.entries;
          if(state.workspaceProjectId)reconcileHouseholdWatches();else await connectToFirebase(next.active);
          connectionManager?.refresh();
        },
      });
      dom.closeFirebaseSetupBtn.addEventListener("click", () => closeModalDialog(dom.firebaseSetupModal));
      dom.firebaseSetupModal.addEventListener("close", () => { state.pendingSetupConfig = null; });
      attachDialogLightDismissFallback(dom.firebaseSetupModal);
      dom.copyFirebaseSetupLinkBtn.addEventListener("click", copyFirebaseSetupLink);

      dom.saveFirebaseSetupBtn.addEventListener("click", async () => {
        dom.fbSetupErrorMsg.classList.add("hidden");
        try {
          if (state.workspaceSwitching || state.pendingWorkspaceWrites || state.authBusy) throw new Error("המתינו לסיום השמירה או ההתחברות לפני המעבר.");
          const registry = readWorkspaceRegistry(window.localStorage);
          const mode = state.setupWorkspaceMode;
          const previous = registry.entries.find(entry => entry.config.projectId === state.workspaceProjectId);
          const pending = mode === "link" ? state.pendingSetupConfig : null;
          const parsed = pending ?? decodeSetupWorkspace(parseFirebaseConfigInput(dom.fbConfigTextarea.value));
          const config = parsed.config;
          if (mode === "edit" && previous && config.projectId !== previous.config.projectId) {
            throw new Error("להוספת פרויקט אחר השתמשו בכפתור הוספת פרויקט קניות.");
          }
          if (!previous || mode !== 'edit') {
            if (!registry.entries.some(entry=>entry.config.projectId===config.projectId) && registry.entries.length >= MAX_HOUSEHOLDS)
              throw new Error('אפשר לחבר עד שמונה משקי בית.');
          }
          const entered = id=>document.getElementById(id).value.trim();
          const appId = entered('fbNativeAppId'), apiKey = entered('fbNativeApiKey'), label = entered('fbWorkspaceLabel');
          const metadata = workspacePresentation({native:appId||apiKey ? { appId, apiKey } : parsed.native, label:label||parsed.label});
          const entry = { config, collections: pending?.collections ?? (mode === "edit" ? previous?.collections : null) ?? parsed.collections ?? DEFAULT_COLLECTIONS,
            ...metadata, source: pending ? "link" : "manual" };
          const next = upsertWorkspace(registry, entry, { replace: mode === "edit" });
          const id = next.active;
          const sameProject = pending && state.workspaceProjectId === id && state.auth;
          // An installed WebKit app can hand Google sign-in to a separate window.
          // Review the invite first and then use a dedicated, trusted sign-in tap.
          const installed = document.documentElement.hasAttribute('data-grocery-standalone');
          const launchImmediately = pending && !state.firebaseApp && !installed;
          saveWorkspaceRegistry(window.localStorage, next);
          state.workspaces = next.entries;
          dom.saveFirebaseSetupBtn.disabled = true;
          state.pendingSetupConfig = null;
          closeModalDialog(dom.firebaseSetupModal);
          if (sameProject) {
            renderWorkspaceSwitch();
            reconcileHouseholdWatches();
            if (state.authStage === "signed-out" && !installed) void handleGoogleAuthClick();
            return;
          }
          state.workspaceSwitching = true;
          switchTab("shopping", false);
          state.catalogFilterQuery = "";
          dom.catalogFilterInput.value = "";
          const connection = connectToFirebase(id);
          if (launchImmediately && state.auth) void handleGoogleAuthClick(true);
          if (await connection && !pending) showSaveConfirmation("פרטי הפרויקט נשמרו");
        } catch (err) {
          dom.fbSetupErrorMsg.textContent = err.message;
          dom.fbSetupErrorMsg.classList.remove("hidden");
          dom.fbProjectConfigDetails.open = true;
        } finally {
          state.workspaceSwitching = false;
          renderWorkspaceSwitch();
          dom.saveFirebaseSetupBtn.disabled = false;
        }
      });
    }

    // ==================== BOOTSTRAP ====================
    const { renderCatalogView:paintCatalogView, renderCategoryDatalistAndChips, dismissCatalogPicker } = createCatalogView({
      dom: {
        catalogCategorySelect: dom.catalogCategorySelect,
        catalogCountBadge: dom.catalogCountBadge,
        catalogCategoriesContainer: dom.catalogCategoriesContainer,
        catalogEmptyState: dom.catalogEmptyState,
        existingCategoriesDatalist: dom.existingCategoriesDatalist,
        existingCategoryChips: dom.existingCategoryChips,
        catalogCategoryInput: dom.catalogCategoryInput,
      },
      readModel: () => ({
        catalogProducts: viewedCatalogProducts(),
        shoppingItems: visibleCatalog?.active?state.shoppingItems:emptyCatalog,
        catalogWritable: viewedCatalogReady(),
        selectedCategory: state.selectedCatalogCategory,
        query: state.catalogFilterQuery,
        collapsedCategories: state.collapsedCategories,
      }),
      catalogDestinations:webCatalogDestinations,
      resetCategory: value => { state.selectedCatalogCategory = value; },
      onAddToList: handleAddCatalogProductToCart,
      onEdit: openEditCatalogModal,
      onDelete: requestDeleteCatalogProduct,
    });
    function renderCatalogView(){
      paintCatalogView();paintCatalogChrome();
      dom.catalogEmptyState.classList.toggle('hidden',viewedCatalogStatus()!=='ready'||viewedCatalogProducts().size>0);
    }
    if (SHARED_SHOPPING_TABS_ENABLED) {
      document.documentElement.setAttribute("data-shopping-tabs", "");
    } else {
      dom.shoppingListPanel.removeAttribute("role");
      dom.shoppingListPanel.removeAttribute("tabindex");
    }
    const theme = createGroceryTheme({
      root: document.documentElement,
      icon: dom.themeToggleIcon,
      label: dom.themeToggleMode,
      toggle: dom.themeToggleBtn,
      getStorage: () => window.localStorage,
    });
    theme.init();
    configureHomeScreen(window);
    switchTab("shopping", false);
    bindEvents();
    connectToFirebase();
    const launchedFromSetup = new URLSearchParams(window.location.hash.slice(1)).has(FIREBASE_SETUP_FRAGMENT);
    readSetupLink();
    installGroceryGuides().afterSplash({ skip:launchedFromSetup });
    window.addEventListener("hashchange", readSetupLink);
