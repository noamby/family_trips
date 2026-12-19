// RV presentation cache only: simulated weather and Wikipedia images, not cloud checklist sync.
function createTripMediaCache({ getTrip, tripCacheKey, weather, renderDayNav, renderContent }) {
    let isSyncing = false;
    const hasCache = () => localStorage.getItem(tripCacheKey('rv_sync_completed'));
    const readImage = topic => localStorage.getItem(tripCacheKey(`rv_img_${topic}`));

    async function refresh() {
        const trip = getTrip();
        if (isSyncing || !trip?.mediaSync) return;
        const tripData = trip.camps;
        isSyncing = true;
        updateSyncIndicator('syncing');

        renderDayNav();
        renderContent();

        const banner = document.getElementById('sync-banner');
        const progress = document.getElementById('sync-progress-bar');
        const status = document.getElementById('sync-status-text');
        const percentage = document.getElementById('sync-percentage');
        const detailText = document.getElementById('sync-detail-text');

        const hubSyncIcon = document.getElementById('hub-sync-icon');
        const hubSyncBg = document.getElementById('hub-sync-bg');
        if(hubSyncIcon) hubSyncIcon.classList.add('fa-spin');

        banner.classList.remove('translate-y-[200%]', 'opacity-0');

        const updateVisualProgress = (pct) => {
            pct = Math.min(100, Math.max(0, pct));
            progress.style.width = `${pct}%`;
            percentage.innerText = `${pct}%`;
            if(hubSyncBg) hubSyncBg.style.background = `conic-gradient(rgba(59,130,246,1) ${pct}%, transparent ${pct}%)`;
        };

        status.innerText = "Generating Forecast...";
        updateVisualProgress(5);
        detailText.innerText = "Simulating regional weather models...";
        await new Promise(r => setTimeout(r, 400));

        const conditions = [
            { icon: 'fa-sun text-amber-400', type: 'Sunny' },
            { icon: 'fa-cloud-sun text-amber-500 opacity-90', type: 'Cloudy' },
            { icon: 'fa-cloud-rain text-blue-400', type: 'Rain' }
        ];
        tripData.forEach((camp, cIdx) => {
            camp.days.forEach((day, dIdx) => {
                const randCond = conditions[Math.floor(Math.random() * conditions.length)];
                const temp = Math.floor(Math.random() * 11) + 18;
                localStorage.setItem(tripCacheKey(`rv_w_${cIdx}_${dIdx}`), JSON.stringify({ temp, icon: randCond.icon }));
            });
        });
        loadWeatherFromCache();
        renderDayNav();

        status.innerText = "Indexing Topics...";
        updateVisualProgress(10);
        detailText.innerText = "Gathering all points of interest...";
        await new Promise(r => setTimeout(r, 400));

        let allTopics = new Set();
        tripData.forEach(camp => camp.days.forEach(day => [day.optionA, day.optionB, day.optionC].forEach(opt => {
            if (opt && opt.wikiTopics) opt.wikiTopics.forEach(t => allTopics.add(t));
        })));
        const topicsArray = Array.from(allTopics);
        const totalTopics = topicsArray.length;

        status.innerText = "Downloading Images...";
        const batchSize = 40;
        let fetchedUrls = [];

        for (let b = 0; b < topicsArray.length; b += batchSize) {
            const batch = topicsArray.slice(b, b + batchSize);
            detailText.innerText = `Querying Wikipedia API (Batch ${Math.floor(b/batchSize) + 1})...`;

            try {
                const queryStr = batch.map(t => encodeURIComponent(t)).join('|');
                const res = await fetch(`https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&format=json&piprop=original&titles=${queryStr}&origin=*`);
                const data = await res.json();
                if (data && data.query && data.query.pages) {
                    Object.values(data.query.pages).forEach(page => {
                        if (page.title) {
                            const cacheKey = tripCacheKey(`rv_img_${page.title}`);
                            if (page.original && page.original.source) {
                                localStorage.setItem(cacheKey, page.original.source);
                                fetchedUrls.push(page.original.source);
                            } else {
                                localStorage.setItem(cacheKey, 'null');
                            }
                        }
                    });
                }
            } catch (e) { console.error("API Fetch Error", e); }
            updateVisualProgress(10 + Math.floor(((b + batch.length) / totalTopics) * 90));
        }

        status.innerText = "Preloading Images...";
        detailText.innerText = "Preparing images for the itinerary...";
        const totalUrls = fetchedUrls.length;
        let preloadedCount = 0;

        if (totalUrls > 0) {
            const maxConcurrency = 10;
            let activePreloads = 0;
            let currentIndex = 0;

            await new Promise(resolve => {
                function next() {
                    if (preloadedCount >= totalUrls) return resolve();
                    while (activePreloads < maxConcurrency && currentIndex < totalUrls) {
                        activePreloads++;
                        const img = new Image();
                        const onComplete = () => {
                            activePreloads--; preloadedCount++;
                            if (preloadedCount % 5 === 0) renderContent();
                            next();
                        };
                        img.onload = onComplete; img.onerror = onComplete;
                        img.src = fetchedUrls[currentIndex++];
                    }
                }
                next();
            });
        }

        localStorage.setItem(tripCacheKey('rv_sync_completed'), 'true');
        status.innerText = "Sync Complete!";
        detailText.innerText = "Weather and image cache prepared.";
        updateVisualProgress(100);

        setTimeout(() => {
            banner.classList.add('translate-y-[200%]', 'opacity-0');
            if(hubSyncIcon) hubSyncIcon.classList.remove('fa-spin');
            if(hubSyncBg) hubSyncBg.style.background = `conic-gradient(rgba(59,130,246,1) 0%, transparent 0%)`;
            isSyncing = false;
            updateSyncIndicator('ready');
            setTimeout(() => { loadWeatherFromCache(); renderDayNav(); renderContent(); }, 500);
        }, 2500);
    }

    function updateSyncIndicator(syncState) {
        const ind = document.getElementById('sync-status-indicator');
        if(!ind) return;
        if (syncState === 'syncing') {
            ind.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-blue-400 text-xs"></i><span class="text-[10px] font-bold text-blue-400 uppercase tracking-wider">Syncing</span>`;
            ind.className = "bg-blue-900/40 px-3 py-1.5 rounded-lg border border-blue-800/50 shadow-inner flex items-center gap-1.5 transition-all";
        } else if (syncState === 'ready') {
            ind.innerHTML = `<i class="fa-solid fa-cloud-check text-emerald-400 text-xs"></i><span class="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Cache Ready</span>`;
            ind.className = "bg-emerald-900/40 px-3 py-1.5 rounded-lg border border-emerald-800/50 shadow-inner flex items-center gap-1.5 transition-all";
        }
    }

    function loadWeatherFromCache() {
        getTrip().camps.forEach((camp, cIdx) => {
            weather[cIdx] = {};
            camp.days.forEach((day, dIdx) => {
                const w = localStorage.getItem(tripCacheKey(`rv_w_${cIdx}_${dIdx}`));
                if (w) {
                    try {
                        const parsed = JSON.parse(w);
                        if (Number.isFinite(parsed?.temp) && typeof parsed.icon === 'string' && /^[a-z0-9 -]+$/.test(parsed.icon)) weather[cIdx][dIdx] = parsed;
                    } catch (_) { /* Invalid cache entries should not stop the itinerary. */ }
                }
            });
        });
    }

    return { refresh, loadWeatherFromCache, updateSyncIndicator, hasCache, readImage, isSyncing: () => isSyncing };
}
