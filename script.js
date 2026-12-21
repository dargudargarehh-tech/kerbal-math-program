import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
    getDatabase,
    ref,
    push,
    get,
    query,
    orderByChild,
    limitToLast
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// Your web app's Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyAZaexgzz7QKFtFshvuwx7LzDP56HwDH80",
    authDomain: "kerbal-math-program-e4d93.firebaseapp.com",
    databaseURL: "https://kerbal-math-program-e4d93-default-rtdb.firebaseio.com",
    projectId: "kerbal-math-program-e4d93",
    storageBucket: "kerbal-math-program-e4d93.firebasestorage.app",
    messagingSenderId: "612123038673",
    appId: "1:612123038673:web:4f882ac744507d4e9586f0",
    measurementId: "G-EL3ZJ7BJT0"
};

// Initialize Firebase
const fbApp = initializeApp(firebaseConfig);
getAnalytics(fbApp);
const db = getDatabase(fbApp);
const scoresRef = ref(db, "leaderboard");

(function() {
    // --- WEB AUDIO SYNTHESIZER (NO EXTERNAL FILES NEEDED) ---
    let audioCtx = null;
    let isMuted = false;

    const playTone = (freq, duration = 0.1, type = 'sine', volume = 0.12) => {
        if (isMuted) return;
        try {
            if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
            gain.gain.setValueAtTime(volume, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + duration);
        } catch (e) { /* Ignore audio errors */ }
    };

    const sfxClick = () => playTone(620, 0.04, 'square', 0.05);
    const sfxCorrect = () => {
        playTone(523.25, 0.1, 'triangle', 0.12);
        setTimeout(() => playTone(659.25, 0.12, 'triangle', 0.12), 70);
        setTimeout(() => playTone(783.99, 0.18, 'triangle', 0.12), 140);
    };
    const sfxWrong = () => {
        playTone(180, 0.25, 'sawtooth', 0.12);
        setTimeout(() => playTone(130, 0.25, 'sawtooth', 0.12), 120);
    };
    const sfxLaunch = () => {
        playTone(90, 0.6, 'sawtooth', 0.14);
        setTimeout(() => playTone(140, 0.7, 'sawtooth', 0.1), 250);
    };
    const sfxShield = () => {
        playTone(440, 0.1, 'sine', 0.14);
        setTimeout(() => playTone(880, 0.2, 'sine', 0.14), 80);
    };
    const sfxKeysAlarm = () => {
        if (isMuted) return;
        const now = audioCtx.currentTime;

        // Low, brooding PS1-style sub drone (detuned chord)
        const droneFreqs = [65.41, 69.30, 98.00]; // C2, C#2 (dissonant tension), G2
        droneFreqs.forEach((freq) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freq, now);
            osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 3.2);

            const filter = audioCtx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(420, now);
            filter.frequency.exponentialRampToValueAtTime(140, now + 3.2);

            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.09, now + 0.35);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 3.2);

            osc.connect(filter);
            filter.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(now);
            osc.stop(now + 3.3);
        });

        // Eerie high glass/bell "Fearful Harmony" overtones
        const bellNotes = [
            { f: 523.25, t: 0.0 },  // C5
            { f: 493.88, t: 0.35 }, // B4
            { f: 392.00, t: 0.75 }, // G4
            { f: 369.99, t: 1.15 }  // F#4 (tritone)
        ];
        bellNotes.forEach(({ f, t }) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(f, now + t);
            osc.frequency.exponentialRampToValueAtTime(f * 0.985, now + t + 1.4);

            gain.gain.setValueAtTime(0.001, now + t);
            gain.gain.linearRampToValueAtTime(0.11, now + t + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.001, now + t + 1.4);

            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(now + t);
            osc.stop(now + t + 1.5);
        });
    };
    // --- CONFIG & PERSISTENCE ---
    const LOCK_DURATION = 5 * 60 * 1000; // 5 Minutes
    const PB_KEY = 'ksp_personal_best';
    const DAILY_DATE_KEY = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

    const checkLock = () => {
        const lockTime = localStorage.getItem('ksp_lockout_end');
        const lockMode = localStorage.getItem('ksp_lockout_mode') || 'advanced';
        return (lockTime && Date.now() < lockTime) ? { time: parseInt(lockTime), mode: lockMode } : null;
    };

    let earthDetached = false;
    let grade = 1,
        streak = 0,
        shields = 0,
        currentAns = 0,
        totalStrikes = 0,
        timeLeft = 0,
        timerInterval,
        adaptiveDifficulty = 0,
        isPaused = false,
        storyInterval = null,
        lbFilterMode = 'all',
        isDailyMission = false,
        dailyIndex = 0,
        dailyProblems = [];

    const elApp = document.getElementById('jeb-mission-control');
    const elHud = document.querySelector('.hud');
    const elTitle = document.getElementById('scr-title');
    const elBottomBar = document.getElementById('title-bottom-bar');
    const elPatchModal = document.getElementById('patch-notes-modal');
    const elLbModal = document.getElementById('leaderboard-modal');
    const elLbList = document.getElementById('leaderboard-list');
    const elStory = document.getElementById('scr-story');
    const elStoryText = document.getElementById('story-text');
    const elGame = document.getElementById('scr-game');
    const elSetup = document.getElementById('scr-setup');
    const elEnd = document.getElementById('scr-end');
    const elInput = document.getElementById('user-ans');
    const elEqn = document.getElementById('display-eqn');
    const elHint = document.getElementById('jeb-hint');
    const elContext = document.getElementById('mission-context');
    const elJeb = document.getElementById('jeb-img');
    const elLost = document.getElementById('telemetry-lost');
    const elLaunchOverlay = document.getElementById('launch-overlay');
    const elRocketSide = document.getElementById('rocket-side-screen');
    const elSideRocket = document.getElementById('side-rocket');
    const elFlames = elSideRocket.querySelector('.flames');
    const elPlanetBadge = document.getElementById('planet-badge');
    const elMuteBtn = document.getElementById('btn-mute');

    elMuteBtn.onclick = () => {
        isMuted = !isMuted;
        elMuteBtn.innerText = isMuted ? 'SFX: OFF' : 'SFX: ON';
        elMuteBtn.classList.toggle('muted', isMuted);
    };

    const getRankName = (lvl) => {
        if (lvl >= 35) return 'KRAKEN SURVIVOR';
        if (lvl >= 20) return 'FLIGHT DIRECTOR';
        if (lvl >= 10) return 'MISSION SPECIALIST';
        if (lvl >= 5) return 'PILOT';
        return 'CADET';
    };

    const getMultiplier = () => Math.min(4, 1 + Math.floor(streak / 3));

    const updatePlanetAndFlames = () => {
        elRocketSide.classList.remove('zone-mun', 'zone-minmus', 'zone-duna', 'zone-jool');
        if (grade >= 35) {
            elRocketSide.classList.add('zone-jool');
            elPlanetBadge.innerText = 'JOOL';
        } else if (grade >= 20) {
            elRocketSide.classList.add('zone-duna');
            elPlanetBadge.innerText = 'DUNA';
        } else if (grade >= 10) {
            elRocketSide.classList.add('zone-minmus');
            elPlanetBadge.innerText = 'MINMUS';
        } else if (grade >= 5) {
            elRocketSide.classList.add('zone-mun');
            elPlanetBadge.innerText = 'MUN';
        } else {
            elPlanetBadge.innerText = 'KERBIN';
        }

        const mult = getMultiplier();
        elFlames.classList.remove('combo-2', 'combo-3', 'combo-4');
        if (mult >= 2) elFlames.classList.add(`combo-${mult}`);
    };

    // --- SEEDED DAILY MISSION (v1.4) ---
    const createSeededRng = (seedStr) => {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < seedStr.length; i++) {
            h ^= seedStr.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return () => {
            h += h << 13; h ^= h >>> 7;
            h += h << 3;  h ^= h >>> 17;
            h += h << 5;
            return (h >>> 0) / 4294967296;
        };
    };

    const buildDailyProblems = () => {
        const rng = createSeededRng('KMP-' + DAILY_DATE_KEY);
        const list = [];
        for (let i = 0; i < 10; i++) {
            const a = Math.floor(rng() * 8) + 2;
            const x = Math.floor(rng() * 12) + 2;
            const b = Math.floor(rng() * 15) + 1;
            if (i < 4) {
                list.push({ ctx: 'Payload Mass', sym: 'M', eqn: `${a} × ${x}`, ans: a * x });
            } else if (i < 8) {
                list.push({ ctx: 'Required Delta-V', sym: 'v', eqn: `${a}(v) + ${b} = ${a * x + b}`, ans: x });
            } else {
                list.push({ ctx: 'Thrust-To-Weight', sym: 'TWR', eqn: `TWR<sup>2</sup> + ${b} = ${x * x + b}`, ans: x });
            }
        }
        return list;
    };

    // --- ROCKET SKINS (v1.4) ---
    const unlockSkinsByPB = () => {
        const pb = parseInt(localStorage.getItem(PB_KEY) || '0', 10);
        const skinSelect = document.getElementById('skin-select');
        if (!skinSelect) return;
        const reqs = { stock: 0, cobalt: 5, crimson: 10, emerald: 20, gold: 35 };
        Array.from(skinSelect.options).forEach((opt) => {
            const needed = reqs[opt.value] || 0;
            opt.disabled = pb < needed;
        });
    };

    const applySelectedSkin = () => {
        const skin = document.getElementById('skin-select')?.value || 'stock';
        elSideRocket.classList.remove('skin-stock', 'skin-cobalt', 'skin-crimson', 'skin-emerald', 'skin-gold');
        elSideRocket.classList.add(`skin-${skin}`);
    };

    // Patch Notes Controls
    document.getElementById('btn-patch-notes').onclick = () => { sfxClick(); elPatchModal.style.display = 'flex'; };
    document.getElementById('btn-close-patch').onclick = () => { sfxClick(); elPatchModal.style.display = 'none'; };
    elPatchModal.onclick = (e) => { if (e.target === elPatchModal) elPatchModal.style.display = 'none'; };

    // --- GLOBAL FIREBASE REALTIME DATABASE LEADERBOARD WITH MODE & DAILY FILTERS ---
    const renderLeaderboard = async () => {
        elLbList.innerHTML = '<div class="lb-empty">Contacting Ground Control...</div>';
        try {
            const targetRef = lbFilterMode === 'daily'
                ? ref(db, `daily_leaderboard/${DAILY_DATE_KEY}`)
                : scoresRef;

            const q = query(targetRef, orderByChild("level"), limitToLast(50));
            const snapshot = await get(q);

            if (!snapshot.exists()) {
                const msg = lbFilterMode === 'daily'
                    ? `No Daily flights logged for ${DAILY_DATE_KEY} yet!`
                    : 'No flights logged yet. Complete a mission to claim #1!';
                elLbList.innerHTML = `<div class="lb-empty">${msg}</div>`;
                return;
            }

            let scores = [];
            snapshot.forEach((child) => {
                scores.push(child.val());
            });

            if (lbFilterMode !== 'all' && lbFilterMode !== 'daily') {
                scores = scores.filter((s) => (s.mode || '').toLowerCase() === lbFilterMode);
            }

            scores.sort((a, b) => b.level - a.level);
            scores = scores.slice(0, 10);

            if (scores.length === 0) {
                elLbList.innerHTML = `<div class="lb-empty">No flights logged in ${lbFilterMode.toUpperCase()} mode yet.</div>`;
                return;
            }

            let html = '<table class="lb-table"><tr><th>#</th><th>CALLSIGN</th><th>LVL</th><th>MODE</th></tr>';
            scores.forEach((entry, idx) => {
                const cls = idx === 0 ? ' class="lb-rank-1"' : '';
                const safeName = String(entry.name || 'JEB').replace(/</g, "&lt;").replace(/>/g, "&gt;");
                html += `<tr${cls}><td>${idx + 1}</td><td>${safeName}</td><td>${entry.level}</td><td style="text-transform:uppercase;">${entry.mode}</td></tr>`;
            });
            html += '</table>';
            elLbList.innerHTML = html;
        } catch (err) {
            console.error(err);
            elLbList.innerHTML = '<div class="lb-empty" style="color:#ef4444;">Signal lost! Could not load leaderboard.</div>';
        }
    };

    document.querySelectorAll('.lb-filter-btn').forEach((btn) => {
        btn.onclick = () => {
            sfxClick();
            document.querySelectorAll('.lb-filter-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            lbFilterMode = btn.dataset.mode;
            renderLeaderboard();
        };
    });

    document.getElementById('btn-leaderboard').onclick = () => {
        sfxClick();
        renderLeaderboard();
        elLbModal.style.display = 'flex';
    };
    document.getElementById('btn-close-lb').onclick = () => { sfxClick(); elLbModal.style.display = 'none'; };
    elLbModal.onclick = (e) => { if (e.target === elLbModal) elLbModal.style.display = 'none'; };

    document.getElementById('btn-save-score').onclick = async () => {
        sfxClick();
        const nameInput = document.getElementById('pilot-name');
        const savedMsg = document.getElementById('score-saved-msg');
        const saveBtn = document.getElementById('btn-save-score');
        const callsign = (nameInput.value.trim() || 'JEB').toUpperCase().slice(0, 12);
        const mode = isDailyMission ? 'daily' : document.getElementById('mode-select').value;
        const targetRef = isDailyMission
            ? ref(db, `daily_leaderboard/${DAILY_DATE_KEY}`)
            : scoresRef;

        saveBtn.disabled = true;
        savedMsg.innerText = 'Transmitting to Ground Control...';

        try {
            await push(targetRef, {
                name: callsign,
                level: grade,
                mode: mode,
                createdAt: Date.now()
            });
            savedMsg.innerText = isDailyMission
                ? `Logged Daily (${DAILY_DATE_KEY}): ${callsign} — LVL ${grade}!`
                : `Logged globally: ${callsign} — LVL ${grade}!`;
        } catch (err) {
            console.error(err);
            savedMsg.innerText = 'Transmission failed. Check Database URL/rules.';
            saveBtn.disabled = false;
        }
    };

    // --- MOBILE ON-SCREEN KEYPAD ---
    document.getElementById('mobile-keypad').addEventListener('click', (e) => {
        const key = e.target.dataset.key;
        if (!key) return;
        sfxClick();
        if (key === 'clear') {
            elInput.value = '';
        } else if (key === 'back') {
            elInput.value = elInput.value.slice(0, -1);
        } else if (key === '-') {
            elInput.value = elInput.value.startsWith('-') ? elInput.value.slice(1) : '-' + elInput.value;
        } else if (key === 'enter') {
            checkAnswer();
        } else {
            elInput.value += key;
        }
    });

    // Story Typewriter
    const fullStory = 
        "YEAR 2026 — KERBAL SPACE CENTER.\n\n" +
        "Commander Jebediah Kerman is strapped into the cockpit of the Artemis II craft, ready for launch. " +
        "Just minutes before ignition, a stray snack crumb shorted out the main guidance computer!\n\n" +
        "Mission Control needs YOU to act as the backup flight computer. " +
        "Solve each orbital burn manually to push Jeb higher into space—but watch out! " +
        "Five bad burns will summon the dreaded SPACE KRAKEN.";

    const startStory = () => {
        sfxClick();
        elApp.classList.remove('title-bg');
        elTitle.style.display = 'none';
        elBottomBar.style.display = 'none';
        elPatchModal.style.display = 'none';
        elLbModal.style.display = 'none';
        elStory.style.display = 'block';
        elStoryText.innerText = '';
        let i = 0;
        clearInterval(storyInterval);
        storyInterval = setInterval(() => {
            elStoryText.innerText += fullStory[i];
            i++;
            if (i >= fullStory.length) {
                clearInterval(storyInterval);
            }
        }, 25);
    };

    const goToSetup = () => {
        sfxClick();
        clearInterval(storyInterval);
        elApp.classList.remove('title-bg');
        elTitle.style.display = 'none';
        elBottomBar.style.display = 'none';
        elPatchModal.style.display = 'none';
        elLbModal.style.display = 'none';
        elStory.style.display = 'none';
        elSetup.style.display = 'block';
        elHud.style.display = 'flex';
        unlockSkinsByPB();
        updateHUD();
    };

    document.getElementById('btn-start-title').onclick = startStory;
    document.getElementById('btn-to-setup').onclick = goToSetup;
    document.getElementById('btn-skip-story').onclick = goToSetup;

    const formatTime = (seconds) => {
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const generateProblem = () => {
        const earth = document.querySelector('.earth-horizon');
        if (earthDetached && earth) {
            earth.style.display = 'none';
        }
        if (isDailyMission) {
            const p = dailyProblems[dailyIndex];
            elContext.innerText = `DAILY ${dailyIndex + 1}/10: ${p.ctx}`;
            elInput.placeholder = `${p.sym} = ?`;
            elEqn.innerHTML = p.eqn;
            currentAns = p.ans;
            elInput.value = '';
            elInput.focus();
            return;
        }

        elInput.value = ''; elInput.focus();
        let a, b, c, x, base;
        
        const mode = document.getElementById('mode-select').value;

        let type;
        if (mode === 'adaptive') {
            type = Math.min(4, Math.max(0, Math.floor(adaptiveDifficulty)));
        } else {
            type = Math.min(4, grade - 1);
        }

        const kspContexts = [
            { name: "Payload Mass", symbol: "M" },
            { name: "Required Delta-V", symbol: "v" },
            { name: "Target Apoapsis", symbol: "Ap" },
            { name: "Thrust-To-Weight", symbol: "TWR" },
            { name: "Target Periapsis", symbol: "Pe" }
        ];

        const ctx = kspContexts[type] || kspContexts[0];
        elContext.innerText = `CALCULATE: ${ctx.name}`;
        elInput.placeholder = `${ctx.symbol} = ?`;

        if (mode === 'basic') {
            const ops = ['+', '-', '*'];
            const op = ops[Math.floor(Math.random() * Math.min(ops.length, grade))];
            if (op === '*') {
                a = Math.floor(Math.random() * (grade + 5)) + 2; b = Math.floor(Math.random() * 10) + 2;
                currentAns = a * b; elEqn.innerHTML = `${a} × ${b}`;
            } else if (op === '+') {
                a = Math.floor(Math.random() * (grade * 10)) + 5; b = Math.floor(Math.random() * (grade * 10)) + 5;
                currentAns = a + b; elEqn.innerHTML = `${a} + ${b}`;
            } else {
                a = Math.floor(Math.random() * (grade * 10)) + 20; b = Math.floor(Math.random() * a);
                currentAns = a - b; elEqn.innerHTML = `${a} - ${b}`;
            }
        } else {
            const scale = mode === 'adaptive' ? (adaptiveDifficulty + 1) : grade;
            switch(type) {
                case 0:
                    a = Math.floor(Math.random() * (scale + 3)) + 2; x = Math.floor(Math.random() * (scale * 3)) + 2;
                    c = a * x; currentAns = x; elEqn.innerHTML = `${a} * ${ctx.symbol} = ${c}`; break;
                case 1:
                    a = Math.floor(Math.random() * (scale + 2)) + 2; x = Math.floor(Math.random() * (scale * 2)) + 2;
                    b = Math.floor(Math.random() * 20) + 1; c = (a * x) + b; currentAns = x; elEqn.innerHTML = `${a}(${ctx.symbol}) + ${b} = ${c}`; break;
                case 2:
                    a = Math.floor(Math.random() * 5) + 2; b = Math.floor(Math.random() * 10) + 1;
                    x = b + Math.floor(Math.random() * (scale * 2)) + 1; c = a * (x - b); currentAns = x; elEqn.innerHTML = `${a}(${ctx.symbol} - ${b}) = ${c}`; break;
                case 3:
                    x = Math.floor(Math.random() * (scale + 2)) + 2; b = Math.floor(Math.random() * 20) + 1;
                    c = (x * x) + b; currentAns = x; elEqn.innerHTML = `${ctx.symbol}<sup>2</sup> + ${b} = ${c}`; break;
                case 4:
                    base = Math.floor(Math.random() * (scale + 1)) + 2; x = base * base; a = Math.floor(Math.random() * 5) + 2;
                    c = a * base; currentAns = x; elEqn.innerHTML = `${a}&radic;${ctx.symbol} = ${c}`; break;
            }
        }
    };

    let lockInterval;
    const triggerLockout = (endTime, isInitialLoad = false, lockoutMode = 'advanced') => {
        const overlay = document.getElementById('video-fullscreen');
        const timerDisp = document.getElementById('lockout-timer');
        const resumeBtn = document.getElementById('btn-resume');
        const vidWrapper = document.getElementById('video-container-wrapper');
        const vid = document.getElementById('kraken-video');
        const unlocker = document.getElementById('audio-unlocker');
        const ttContainer = document.getElementById('times-table-container');
        const h1 = overlay.querySelector('h1');
        const p = overlay.querySelector('p');
        overlay.style.display = 'flex';
        sfxKeysAlarm();
        if (lockoutMode === 'basic') {
            vidWrapper.style.display = 'none'; ttContainer.style.display = 'block';
            h1.innerText = "STUDY TIME"; p.innerText = "Catastrophic Math Failure. You must study the Table and go back to preschool.";
            let tableHTML = '<table style="width:100%; border-collapse: collapse; text-align: center; font-size: 1.2rem; background: #020617; color: #4ade80;">';
            tableHTML += '<tr><th style="border: 1px solid #1e293b; padding: 10px; background: #0f172a;">X</th>';
            for(let j=1; j<=20; j++) tableHTML += `<th style="border: 1px solid #1e293b; padding: 10px; color:#f97316; background: #0f172a;">${j}</th>`;
            tableHTML += '</tr>';
            for(let i=1; i<=20; i++) {
                tableHTML += `<tr><th style="border: 1px solid #1e293b; padding: 10px; color:#f97316; background: #0f172a;">${i}</th>`;
                for(let j=1; j<=20; j++) tableHTML += `<td style="border: 1px solid #1e293b; padding: 10px;">${i*j}</td>`;
                tableHTML += '</tr>';
            }
            tableHTML += '</table>'; ttContainer.innerHTML = tableHTML;
        } else {
            vidWrapper.style.display = 'block'; ttContainer.style.display = 'none';
            h1.innerText = "KRAKEN ATTACK"; p.innerText = "Catastrophic Hull Failure. You hit 5 strikes.";
            vid.src = "https://www.youtube.com/embed/4EMbtrRj0Vk?autoplay=1&rel=0&modestbranding=1";
            if (isInitialLoad) {
                unlocker.style.display = 'flex';
                unlocker.onclick = () => { unlocker.style.display = 'none'; vid.src = vid.src; };
            } else { unlocker.style.display = 'none'; }
        }
        const updateLockClock = () => {
            const diff = endTime - Date.now();
            if (diff <= 0) {
                clearInterval(lockInterval); localStorage.removeItem('ksp_lockout_end'); localStorage.removeItem('ksp_lockout_mode');
                resumeBtn.disabled = false; resumeBtn.innerText = "RESUME FLIGHT";
                timerDisp.innerText = "CLEARANCE GRANTED"; timerDisp.style.color = "#4ade80"; timerDisp.style.textShadow = "0 0 20px #4ade80";
            } else {
                const h = Math.floor(diff / 3600000).toString().padStart(2, '0');
                const m = Math.floor((diff % 3600000) / 60000).toString().padStart(2, '0');
                const s = Math.floor((diff % 60000) / 1000).toString().padStart(2, '0');
                timerDisp.innerText = h + ":" + m + ":" + s;
            }
        };
        lockInterval = setInterval(updateLockClock, 1000); updateLockClock();
    };

    const flashScreen = (isCorrect) => {
        elGame.classList.remove('anim-correct', 'anim-wrong', 'anim-shield'); void elGame.offsetWidth; 
        elGame.classList.add(isCorrect ? 'anim-correct' : 'anim-wrong');
        if (!isCorrect) {
            elApp.classList.remove('anim-shake'); void elApp.offsetWidth; elApp.classList.add('anim-shake');
            elJeb.style.filter = "drop-shadow(0 15px 15px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 40px rgba(239, 68, 68, 1))";
            setTimeout(() => { elJeb.style.filter = ""; elApp.classList.remove('anim-shake'); }, 600);
        }
    };

    const finishMission = (headline) => {
        clearInterval(timerInterval);
        isPaused = false;
        document.getElementById('btn-pause').innerText = 'Pause Session';
        elGame.style.display = 'none';
        elEnd.style.display = 'block';
        elRocketSide.style.display = 'none';

        const prevPB = parseInt(localStorage.getItem(PB_KEY) || '0', 10);
        const pbBanner = document.getElementById('pb-banner');
        if (grade > prevPB) {
            localStorage.setItem(PB_KEY, String(grade));
            pbBanner.style.display = 'inline-block';
        } else {
            pbBanner.style.display = 'none';
        }

        document.getElementById('final-stats').innerHTML =
            `${headline}<br>
            <span style="font-size: 3rem; color: #60a5fa; text-shadow: 0 0 20px #60a5fa;">
            LEVEL ${grade}</span>`;
    };

    const checkAnswer = () => {
        if (!elInput.value) return; 
        const val = parseInt(elInput.value);
        const mode = document.getElementById('mode-select').value;
        
        if (val === currentAns) {
            sfxCorrect();
            flashScreen(true);
            streak++;
            const mult = getMultiplier();
            elHint.innerText = mult > 1 ? `COMBO x${mult}! Boost engines firing!` : "Good burn! Orbit stabilizing.";
            elHint.style.color = "#4ade80";
            elHint.style.textShadow = "0 0 10px rgba(74, 222, 128, 0.8)";
            elHint.style.background = "rgba(74, 222, 128, 0.15)";
            elHint.style.borderColor = "rgba(74, 222, 128, 0.4)";

            if (streak > 0 && streak % 10 === 0 && shields < 3) {
                shields++;
                sfxShield();
                elHint.innerText = `SHIELD EARNED! (${shields}/3) — Kraken Defense ready!`;
            }

            if (!earthDetached) {
                elRocketSide.classList.remove('boost-earth');
                void elRocketSide.offsetWidth;
                elRocketSide.classList.add('boost-earth');
                earthDetached = true;
                setTimeout(() => {
                    const earth = document.querySelector('.earth-horizon');
                    if (earth) earth.style.display = 'none';
                }, 2400);
            }

            elSideRocket.classList.remove('orbit');
            void elSideRocket.offsetWidth;
            elSideRocket.classList.add('orbit');
            setTimeout(() => { elSideRocket.classList.remove('orbit'); }, 2500);
            setTimeout(() => {
                elRocketSide.classList.remove('boost-earth');
                const earth = document.querySelector('.earth-horizon');
                if (earth) {
                    earth.style.animation = 'none';
                    void earth.offsetWidth;
                    earth.style.animation = '';
                }
            }, 2500);

            grade += mult;
            if (mode === 'adaptive' && !isDailyMission) {
                adaptiveDifficulty = Math.min(4.9, adaptiveDifficulty + 1);
            }
            updateHUD();

            if (isDailyMission) {
                dailyIndex++;
                if (dailyIndex >= dailyProblems.length) {
                    finishMission(`DAILY MISSION (${DAILY_DATE_KEY}) COMPLETE!`);
                    return;
                }
            }
            generateProblem();
        } else {
            if (shields > 0) {
                shields--;
                sfxShield();
                elGame.classList.remove('anim-correct', 'anim-wrong', 'anim-shield');
                void elGame.offsetWidth;
                elGame.classList.add('anim-shield');
                elHint.innerText = `SHIELD BLOCKED STRIKE! (${shields} left)`;
                elHint.style.color = '#38bdf8';
                elHint.style.textShadow = '0 0 12px rgba(56, 189, 248, 0.9)';
                elHint.style.background = 'rgba(56, 189, 248, 0.15)';
                elHint.style.borderColor = 'rgba(56, 189, 248, 0.5)';
                updateHUD();
                elInput.value = '';
                elInput.focus();
                return;
            }

            sfxWrong();
            flashScreen(false);
            streak = 0;
            totalStrikes++; 
            elHint.innerText = "Staging error! Combo lost.";
            elHint.style.color = "#ef4444"; elHint.style.textShadow = "0 0 15px rgba(239, 68, 68, 0.9)"; 
            elHint.style.background = "rgba(239, 68, 68, 0.25)"; elHint.style.borderColor = "rgba(239, 68, 68, 0.6)";
            
            if (mode === 'adaptive' && !isDailyMission) {
                adaptiveDifficulty = Math.max(0, adaptiveDifficulty - 1);
            }
            updateHUD(); elInput.value = ''; elInput.focus();

            if (totalStrikes >= 5) {
                clearInterval(timerInterval); 
                elRocketSide.style.display = 'none';
                const end = Date.now() + LOCK_DURATION; 
                
                let penaltyMode = mode;
                if (mode === 'adaptive') {
                    penaltyMode = Math.floor(adaptiveDifficulty) < 2 ? 'basic' : 'advanced';
                }

                localStorage.setItem('ksp_lockout_end', end);
                localStorage.setItem('ksp_lockout_mode', penaltyMode);
                triggerLockout(end, false, penaltyMode);
            } else {
                if (mode !== 'adaptive' && !isDailyMission) grade = Math.max(1, grade - 1); 
                updateHUD();
                generateProblem(); 
            }
        }
    };

    const updateHUD = () => {
        document.getElementById('stat-rank').innerText = getRankName(grade);
        document.getElementById('stat-grade').innerText = `LVL: ${grade}`;
        document.getElementById('stat-streak').innerText = `COMBO: x${getMultiplier()}`;
        document.getElementById('stat-shields').innerText = `SHIELD: ${shields}`;
        document.getElementById('stat-wrong').innerText = `STRIKES: ${totalStrikes}/5`;
        document.getElementById('stat-timer').innerText = `T-MINUS: ${formatTime(timeLeft)}`;
        updatePlanetAndFlames();
    };

    document.addEventListener("visibilitychange", () => {
        if (document.hidden && elGame.style.display === 'block') {
            clearInterval(timerInterval); elGame.style.display = 'none'; elRocketSide.style.display = 'none';
            elLost.style.display = 'block';
            setTimeout(() => {
                elLost.style.display = 'none'; elSetup.style.display = 'block';
                grade = 1; streak = 0; shields = 0; totalStrikes = 0; timeLeft = 0; adaptiveDifficulty = 0;
                isDailyMission = false; updateHUD();
            }, 2500);
        }
    });

    const activeLock = checkLock();
    if (activeLock) triggerLockout(activeLock.time, true, activeLock.mode);

    const startMissionTimer = () => {
        clearInterval(timerInterval);
        timerInterval = setInterval(() => {
            timeLeft--;
            updateHUD();
            if (timeLeft <= 0) {
                finishMission(isDailyMission
                    ? `DAILY MISSION (${DAILY_DATE_KEY}) TIME UP:`
                    : `Final Orbit Reached (${getRankName(grade)}):`);
            }
        }, 1000);
    };

    const togglePause = () => {
        sfxClick();
        const pauseBtn = document.getElementById('btn-pause');
        if (!isPaused) {
            isPaused = true;
            clearInterval(timerInterval);
            elGame.style.display = 'none';

            let pauseScreen = document.getElementById('pause-screen');
            if (!pauseScreen) {
                pauseScreen = document.createElement('div');
                pauseScreen.id = 'pause-screen';
                pauseScreen.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:radial-gradient(circle,#0f172a 0%,#020617 100%);z-index:100006;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fbbf24;font-family:"Share Tech Mono",monospace;text-align:center;';
                pauseScreen.innerHTML = `
                    <h1 style="font-size:5rem;margin-bottom:20px;text-shadow:0 0 30px #fbbf24;">MISSION PAUSED</h1>
                    <p style="font-size:2rem;color:#cbd5e1;margin-bottom:40px;">Ground Control has paused the mission.</p>
                    <button id="pause-resume-btn" style="font-size:2rem;padding:20px 50px;cursor:pointer;border:none;border-radius:12px;background:#22c55e;color:white;font-family:inherit;box-shadow:0 0 25px rgba(34,197,94,0.6);">RESUME MISSION</button>
                `;
                document.body.appendChild(pauseScreen);
            } else {
                pauseScreen.style.display = 'flex';
            }

            pauseBtn.innerText = 'Pause Session';
            document.getElementById('pause-resume-btn').onclick = () => {
                sfxClick();
                isPaused = false;
                pauseScreen.style.display = 'none';
                elGame.style.display = 'block';
                startMissionTimer();
            };
        }
    };

    document.getElementById('btn-submit').onclick = checkAnswer;
    document.getElementById('btn-pause').onclick = togglePause;
    elInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
            checkAnswer();
        } else if (e.key.length === 1) {
            sfxClick();
        }
    };

    document.getElementById('btn-ignite').onclick = () => {
        sfxLaunch();
        isDailyMission = false;
        grade = 1; streak = 0; shields = 0; totalStrikes = 0; adaptiveDifficulty = 0;
        timeLeft = parseInt(document.getElementById('time-limit').value);
        applySelectedSkin();
        elSetup.style.display = 'none';
        elLaunchOverlay.style.display = 'flex';
        elHud.style.display = 'none';
        elApp.classList.add('anim-shake');
        
        setTimeout(() => {
            elLaunchOverlay.style.display = 'none';
            elHud.style.display = 'flex';
            elApp.classList.remove('anim-shake');
            elGame.style.display = 'block'; elRocketSide.style.display = 'block';
            elHint.innerText = "Awaiting orbital insertion data..."; elHint.style.color = "#fb923c";
            elHint.style.textShadow = "0 0 10px rgba(251, 146, 60, 0.8)"; elHint.style.background = "rgba(251, 146, 60, 0.15)";
            elHint.style.borderColor = "rgba(251, 146, 60, 0.3)";
            updateHUD(); generateProblem();
            startMissionTimer();
        }, 2500);
    };

    document.getElementById('btn-daily-mission').onclick = () => {
        sfxLaunch();
        isDailyMission = true;
        dailyProblems = buildDailyProblems();
        dailyIndex = 0;
        grade = 1; streak = 0; shields = 0; totalStrikes = 0;
        timeLeft = 180; // 3-minute daily sprint
        applySelectedSkin();
        elSetup.style.display = 'none';
        elLaunchOverlay.style.display = 'flex';
        elHud.style.display = 'none';
        elApp.classList.add('anim-shake');

        setTimeout(() => {
            elLaunchOverlay.style.display = 'none';
            elHud.style.display = 'flex';
            elApp.classList.remove('anim-shake');
            elGame.style.display = 'block'; elRocketSide.style.display = 'block';
            elHint.innerText = `Daily Challenge ${DAILY_DATE_KEY} — Good luck!`;
            elHint.style.color = "#4ade80";
            updateHUD(); generateProblem();
            startMissionTimer();
        }, 2500);
    };

    document.getElementById('btn-return-menu').onclick = () => {
        sfxClick();
        elEnd.style.display = 'none';
        elHud.style.display = 'none';
        elApp.classList.add('title-bg');
        elTitle.style.display = 'block';
        elBottomBar.style.display = 'flex';
        document.getElementById('btn-save-score').disabled = false;
        document.getElementById('score-saved-msg').innerText = '';
        document.getElementById('pilot-name').value = '';
        document.getElementById('pb-banner').style.display = 'none';
        unlockSkinsByPB();
    };

    document.getElementById('btn-resume').onclick = () => { 
        sfxClick();
        document.getElementById('video-fullscreen').style.display = 'none'; 
        document.getElementById('kraken-video').src = ""; 
        elGame.style.display = 'block';
        elRocketSide.style.display = 'block';
        updateHUD();
        generateProblem();
        startMissionTimer();
    };

    document.getElementById('btn-bypass').onclick = () => {
        sfxClick();
        totalStrikes = Math.min(4, totalStrikes + 2);
        clearInterval(lockInterval);
        localStorage.removeItem('ksp_lockout_end');
        localStorage.removeItem('ksp_lockout_mode');
        
        document.getElementById('video-fullscreen').style.display = 'none';
        document.getElementById('kraken-video').src = "";
        elGame.style.display = 'block';
        elRocketSide.style.display = 'block';
        
        updateHUD();
        generateProblem();
        startMissionTimer();
    };

    // --- JUPITER 2011 / KEYS SECRET CODE EASTER EGG ---
  const elKeysOverlay = document.getElementById('keys-overlay');
  let keyBuffer = '';

  const triggerKeysEasterEgg = () => {
      sfxKeysAlarm();
      elApp.classList.remove('anim-shake');
      void elApp.offsetWidth;
      elApp.classList.add('anim-shake');

      if (elPlanetBadge) elPlanetBadge.innerText = 'JUPITER (2011)';
      const rankEl = document.getElementById('stat-rank');
      if (rankEl) rankEl.innerText = 'O. ALGO SURVIVOR';

      elKeysOverlay.style.display = 'flex';
  };

  document.addEventListener('keydown', (e) => {
      if (e.key.length !== 1) return;
      keyBuffer = (keyBuffer + e.key.toUpperCase()).slice(-8);
      if (
          keyBuffer.endsWith('KEYS') ||
          keyBuffer.endsWith('KEIS') ||
          keyBuffer.endsWith('OALGO')
      ) {
          keyBuffer = '';
          triggerKeysEasterEgg();
      }
  });

  document.getElementById('btn-close-keys').onclick = () => {
      sfxClick();
      elKeysOverlay.style.display = 'none';
      elApp.classList.remove('anim-shake');
  };
})();
