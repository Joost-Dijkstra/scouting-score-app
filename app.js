const STORAGE_KEY = "scouting-score-app-v1";
const RANDOM_PREVIEW_ONCE_KEY = "scouting-score-app-random-preview-once";
const PENALTY_EXTRA_SECONDS = 10;
const APP_INSTANCE_ID = "main";
const SHARED_LOGIN_PASSWORD = "CC2026";
const SUPABASE_URL = window.APP_CONFIG?.supabaseUrl || "PASTE_YOUR_SUPABASE_URL_HERE";
const SUPABASE_ANON_KEY = window.APP_CONFIG?.supabaseAnonKey || "PASTE_YOUR_SUPABASE_ANON_KEY_HERE";

const DEFAULT_GAMES = [
  "Skilatten",
  "Dakgoot",
  "Dubbele schoen",
  "Vliegend tapijt",
  "4 persoons broek",
  "Fun slang",
  "Kruiptunnel",
  "Skippy slang",
  "Wereldbal",
  "Groot zaklopen"
];

const state = loadState();
state.auth = {
  session: null,
  currentUserName: "",
  isConfigured: hasSupabaseConfig(),
  isOnlineReady: false
};

const uiState = {
  expandedEntryKey: null
};

let supabaseClient = null;
let realtimeChannel = null;
let suppressRemoteRefresh = false;

const elements = {
  authShell: document.getElementById("authShell"),
  setupNotice: document.getElementById("setupNotice"),
  loginForm: document.getElementById("loginForm"),
  loginNameInput: document.getElementById("loginNameInput"),
  loginPasswordInput: document.getElementById("loginPasswordInput"),
  authFeedback: document.getElementById("authFeedback"),
  heroTeamCount: document.getElementById("heroTeamCount"),
  sessionNameLabel: document.getElementById("sessionNameLabel"),
  syncStatusLabel: document.getElementById("syncStatusLabel"),
  logoutBtn: document.getElementById("logoutBtn"),
  teamCountInput: document.getElementById("teamCountInput"),
  gameCountInput: document.getElementById("gameCountInput"),
  teamNameList: document.getElementById("teamNameList"),
  gameNameList: document.getElementById("gameNameList"),
  inputTeamsContainer: document.getElementById("inputTeamsContainer"),
  inputFeedback: document.getElementById("inputFeedback"),
  leaderboardHighlights: document.getElementById("leaderboardHighlights"),
  leaderboardCharts: document.getElementById("leaderboardCharts"),
  totalLeaderboard: document.getElementById("totalLeaderboard"),
  winsLeaderboard: document.getElementById("winsLeaderboard"),
  pointsLeaderboard: document.getElementById("pointsLeaderboard"),
  timesOverviewTable: document.getElementById("timesOverviewTable"),
  perGameContainer: document.getElementById("perGameContainer"),
  exportSummary: document.getElementById("exportSummary"),
  exportPreview: document.getElementById("exportPreview"),
  exportFeedback: document.getElementById("exportFeedback")
};

document.addEventListener("DOMContentLoaded", init);
window.addEventListener("unhandledrejection", handleUnhandledRejection);

async function init() {
  maybeAutofillRandomPreview();
  bindTabNavigation();
  bindSettingsActions();
  bindAuthActions();
  renderAuthState();
  renderAll();

  if (!state.auth.isConfigured) {
    setSyncStatus("Supabase nog niet gekoppeld");
    setAuthFeedback("Koppel eerst Supabase in app.js en voer daarna het SQL-bestand uit.", true);
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      await handleSignedIn(session, false);
    } else {
      handleSignedOut();
    }
  });

  const { data, error } = await supabaseClient.auth.getSession();
  if (error) {
    setAuthFeedback(error.message || "Kon sessie niet herstellen.", true);
    return;
  }

  if (data.session?.user) {
    await handleSignedIn(data.session, true);
  } else {
    setAuthFeedback("Log in met je naam en het afgesproken wachtwoord.");
  }
}

function handleUnhandledRejection(event) {
  const message = String(event.reason?.message || event.reason || "");
  if (!isSupabaseLockMessage(message)) {
    return;
  }

  event.preventDefault();
  setSyncStatus("Extra testvenster actief");

  if (!elements.inputFeedback.classList.contains("error")) {
    setInputFeedback("Meerdere vensters in dezelfde browser delen dezelfde login-sessie. Voor een nette multi-user test gebruik je het liefst incognito of een andere browser.");
  }
}

function isSupabaseLockMessage(message) {
  const text = message.toLowerCase();
  return text.includes("lock") && (
    text.includes("steal") ||
    text.includes("stole it") ||
    text.includes("released because another request")
  );
}

function hasSupabaseConfig() {
  return SUPABASE_URL.startsWith("http") && !SUPABASE_ANON_KEY.includes("PASTE_YOUR");
}

function bindAuthActions() {
  elements.loginForm.addEventListener("submit", handleLoginSubmit);
  elements.logoutBtn.addEventListener("click", handleLogout);
}

function renderAuthState() {
  const isLoggedIn = Boolean(state.auth.session?.user);
  elements.authShell.classList.toggle("active", !isLoggedIn);
  document.querySelector(".app-shell").classList.toggle("hidden", !isLoggedIn && state.auth.isConfigured);
  elements.setupNotice.classList.toggle("hidden", state.auth.isConfigured);
  elements.loginForm.classList.toggle("hidden", !state.auth.isConfigured);
  elements.logoutBtn.classList.toggle("hidden", !isLoggedIn);
  elements.sessionNameLabel.textContent = isLoggedIn ? state.auth.currentUserName : "Niet ingelogd";
  if (!isLoggedIn && !state.auth.isConfigured) {
    document.querySelector(".app-shell").classList.add("hidden");
  }
}

function setAuthFeedback(message, isError = false) {
  elements.authFeedback.textContent = message;
  elements.authFeedback.classList.toggle("error", isError);
}

function setSyncStatus(message) {
  elements.syncStatusLabel.textContent = message;
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  if (!state.auth.isConfigured || !supabaseClient) {
    setAuthFeedback("Supabase is nog niet gekoppeld.", true);
    return;
  }

  const name = elements.loginNameInput.value.trim();
  const password = elements.loginPasswordInput.value.trim();
  if (!name) {
    setAuthFeedback("Vul eerst je naam in.", true);
    return;
  }

  if (password !== SHARED_LOGIN_PASSWORD) {
    setAuthFeedback("Het wachtwoord klopt niet.", true);
    return;
  }

  setAuthFeedback("Inloggen...");
  setSyncStatus("Bezig met aanmelden");

  const email = buildLoginEmail(name);
  let signInResult = await supabaseClient.auth.signInWithPassword({ email, password });

  if (signInResult.error) {
    const signUpResult = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: name
        }
      }
    });

    if (signUpResult.error) {
      setAuthFeedback(signUpResult.error.message || "Inloggen is mislukt.", true);
      setSyncStatus("Aanmelden mislukt");
      return;
    }

    if (!signUpResult.data.session) {
      setAuthFeedback("Nieuwe gebruiker aangemaakt, maar e-mailbevestiging staat nog aan in Supabase. Zet Email confirmations uit en probeer opnieuw.", true);
      setSyncStatus("Email confirmation blokkert login");
      return;
    }

    signInResult = signUpResult;
  }

  if (signInResult.data.session) {
    await handleSignedIn(signInResult.data.session, true, name);
    setAuthFeedback(`Ingelogd als ${name}.`);
  }
}

async function handleLogout() {
  if (!supabaseClient) {
    return;
  }
  await supabaseClient.auth.signOut();
  handleSignedOut();
}

async function handleSignedIn(session, isInitialLoad, fallbackName = "") {
  state.auth.session = session;
  state.auth.currentUserName = getSessionDisplayName(session, fallbackName);
  renderAuthState();
  setSyncStatus(isInitialLoad ? "Gegevens laden..." : "Verbonden");
  await loadRemoteState();
  subscribeToRealtime();
  renderAll();
  setSyncStatus("Online gekoppeld");
}

function handleSignedOut() {
  state.auth.session = null;
  state.auth.currentUserName = "";
  unsubscribeRealtime();
  renderAuthState();
  setSyncStatus(state.auth.isConfigured ? "Log in om te synchroniseren" : "Supabase nog niet gekoppeld");
}

function buildLoginEmail(name) {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");
  return `${slug || "gebruiker"}@scoutscore.local`;
}

function getSessionDisplayName(session, fallbackName = "") {
  return session.user.user_metadata?.display_name || fallbackName || session.user.email || "Onbekend";
}

function renderAll() {
  if (!state.auth.session?.user && state.auth.isConfigured) {
    return;
  }
  ensureResultsShape();
  saveState();
  elements.heroTeamCount.textContent = state.teams.length;
  elements.teamCountInput.value = state.teams.length;
  elements.gameCountInput.value = state.games.length;
  renderTeamNameList();
  renderGameNameList();
  renderInputCards();
  renderLeaderboards();
  renderPerGame();
  renderExportPreview();
}

function maybeAutofillRandomPreview() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("autofill") !== "random") {
    return;
  }

  loadRandomData();
  uiState.expandedEntryKey = `${state.teams[0]?.id || ""}::${state.games[0]?.id || ""}`;
  sessionStorage.setItem(RANDOM_PREVIEW_ONCE_KEY, "done");
}

function bindTabNavigation() {
  document.querySelectorAll(".tab-button").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab-button").forEach((tab) => tab.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.remove("active"));
      button.classList.add("active");
      document.getElementById(`tab-${button.dataset.tab}`).classList.add("active");
      if (button.dataset.tab === "export") {
        renderExportPreview();
      }
    });
  });
}

function bindSettingsActions() {
  document.getElementById("applyTeamCountBtn").addEventListener("click", () => {
    applyTeamCount(Number(elements.teamCountInput.value));
  });

  document.getElementById("applyGameCountBtn").addEventListener("click", () => {
    applyGameCount(Number(elements.gameCountInput.value));
  });

  document.getElementById("sampleDataBtn").addEventListener("click", loadSampleData);
  document.getElementById("resetBtn").addEventListener("click", resetAllData);
  document.getElementById("exportPdfBtn").addEventListener("click", exportToPdf);
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return createDefaultState();
  }

  try {
    const parsed = JSON.parse(raw);
    return sanitizeState(parsed);
  } catch (error) {
    console.warn("Kon opgeslagen gegevens niet lezen, standaarddata geladen.", error);
    return createDefaultState();
  }
}

function createDefaultState() {
  const teams = Array.from({ length: 6 }, (_, index) => ({
    id: createId("team", index),
    name: `Groep ${index + 1}`
  }));

  const games = DEFAULT_GAMES.map((name, index) => ({
    id: createId("game", index),
    name
  }));

  return sanitizeState({ teams, games, results: {} });
}

function sanitizeState(data) {
  const fallbackTeams = Array.from({ length: 6 }, (_, index) => ({
    id: createId("team", index),
    name: `Groep ${index + 1}`
  }));
  const fallbackGames = DEFAULT_GAMES.map((name, index) => ({
    id: createId("game", index),
    name
  }));

  const teams = Array.isArray(data.teams) && data.teams.length
    ? data.teams.map((team, index) => ({
        id: team.id || createId("team", index),
        name: (team.name || `Groep ${index + 1}`).trim() || `Groep ${index + 1}`
      }))
    : fallbackTeams;

  const games = Array.isArray(data.games) && data.games.length
    ? data.games.map((game, index) => ({
        id: game.id || createId("game", index),
        name: (game.name || `Spel ${index + 1}`).trim() || `Spel ${index + 1}`
      }))
    : fallbackGames;

  const results = typeof data.results === "object" && data.results ? data.results : {};
  const cleanState = { teams, games, results };
  ensureResultsShape(cleanState);
  return cleanState;
}

function ensureResultsShape(targetState = state) {
  targetState.teams.forEach((team) => {
    if (!targetState.results[team.id]) {
      targetState.results[team.id] = {};
    }

    targetState.games.forEach((game) => {
      if (!targetState.results[team.id][game.id]) {
        targetState.results[team.id][game.id] = createEmptyResult();
      } else {
        const result = targetState.results[team.id][game.id];
        targetState.results[team.id][game.id] = {
          rawInput: typeof result.rawInput === "string" ? result.rawInput : "",
          status: result.status === "dnf" ? "dnf" : "time",
          seconds: Number.isFinite(result.seconds) ? result.seconds : null,
          ownerId: result.ownerId || null,
          ownerName: result.ownerName || "",
          updatedAt: result.updatedAt || null,
          error: ""
        };
      }
    });

    Object.keys(targetState.results[team.id]).forEach((gameId) => {
      if (!targetState.games.some((game) => game.id === gameId)) {
        delete targetState.results[team.id][gameId];
      }
    });
  });

  Object.keys(targetState.results).forEach((teamId) => {
    if (!targetState.teams.some((team) => team.id === teamId)) {
      delete targetState.results[teamId];
    }
  });
}

function createEmptyResult() {
  return {
    rawInput: "",
    status: "time",
    seconds: null,
    ownerId: null,
    ownerName: "",
    updatedAt: null,
    error: ""
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    teams: state.teams,
    games: state.games,
    results: state.results
  }));
}

function createId(prefix, index) {
  return `${prefix}-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;
}

async function loadRemoteState() {
  if (!supabaseClient || !state.auth.session?.user) {
    return;
  }

  const previousTeams = structuredClone(state.teams);
  const previousGames = structuredClone(state.games);
  const previousResults = structuredClone(state.results);
  setSyncStatus(state.auth.isOnlineReady ? "Online gegevens bijwerken" : "Online gegevens laden");

  const [configResult, scoresResult] = await Promise.all([
    supabaseClient
      .from("app_config")
      .select("*")
      .eq("id", APP_INSTANCE_ID)
      .maybeSingle(),
    supabaseClient
      .from("scores")
      .select("*")
      .eq("app_id", APP_INSTANCE_ID)
  ]);

  if (configResult.error && configResult.error.code !== "PGRST116") {
    setInputFeedback(configResult.error.message || "Kon online instellingen niet laden.", true);
    state.teams = previousTeams;
    state.games = previousGames;
    state.results = previousResults;
    return;
  }

  if (!configResult.data) {
    await bootstrapRemoteConfig();
  } else {
    hydrateConfigFromRemote(configResult.data);
  }

  if (scoresResult.error) {
    setInputFeedback(scoresResult.error.message || "Kon online tijden niet laden.", true);
    state.teams = previousTeams;
    state.games = previousGames;
    state.results = previousResults;
    return;
  }

  applyRemoteScores(scoresResult.data || []);
  state.auth.isOnlineReady = true;
}

async function bootstrapRemoteConfig() {
  if (!supabaseClient) {
    return;
  }

  const payload = {
    id: APP_INSTANCE_ID,
    teams: state.teams,
    games: state.games,
    updated_by_name: state.auth.currentUserName
  };

  const { data, error } = await supabaseClient
    .from("app_config")
    .upsert(payload)
    .select()
    .single();

  if (error) {
    setInputFeedback(error.message || "Kon online instellingen niet initialiseren.", true);
    return;
  }

  hydrateConfigFromRemote(data);
}

function hydrateConfigFromRemote(configRow) {
  state.teams = sanitizeTeams(configRow.teams, state.teams);
  state.games = sanitizeGames(configRow.games, state.games);
  state.results = {};
  ensureResultsShape();
}

function sanitizeTeams(teams, fallbackTeams = createDefaultState().teams) {
  return Array.isArray(teams) && teams.length
    ? teams.map((team, index) => ({
        id: team.id || createId("team", index),
        name: (team.name || `Groep ${index + 1}`).trim() || `Groep ${index + 1}`
      }))
    : fallbackTeams;
}

function sanitizeGames(games, fallbackGames = DEFAULT_GAMES.map((name, index) => ({
  id: createId("game", index),
  name
}))) {
  return Array.isArray(games) && games.length
    ? games.map((game, index) => ({
        id: game.id || createId("game", index),
        name: (game.name || `Spel ${index + 1}`).trim() || `Spel ${index + 1}`
      }))
    : fallbackGames;
}

function applyRemoteScores(rows) {
  state.results = {};
  ensureResultsShape();

  rows.forEach((row) => {
    if (!state.results[row.team_id]?.[row.game_id]) {
      return;
    }

    state.results[row.team_id][row.game_id] = {
      rawInput: row.raw_input || "",
      status: row.status === "dnf" ? "dnf" : "time",
      seconds: Number.isFinite(row.seconds) ? row.seconds : null,
      ownerId: row.created_by || null,
      ownerName: row.created_by_name || "",
      updatedAt: row.updated_at || null,
      error: ""
    };
  });
}

async function saveRemoteConfig() {
  if (!supabaseClient || !state.auth.session?.user) {
    return;
  }

  setSyncStatus("Instellingen opslaan");
  const { error } = await supabaseClient
    .from("app_config")
    .upsert({
      id: APP_INSTANCE_ID,
      teams: state.teams,
      games: state.games,
      updated_by_name: state.auth.currentUserName
    });

  if (error) {
    setInputFeedback(error.message || "Kon instellingen niet online opslaan.", true);
    setSyncStatus("Opslaan mislukt");
    return;
  }

  setSyncStatus("Instellingen online bijgewerkt");
}

async function persistScore(teamId, gameId) {
  if (!supabaseClient || !state.auth.session?.user) {
    return;
  }

  const result = getResult(teamId, gameId);
  if (!canEditResult(result)) {
    setInputFeedback("Deze tijd is door iemand anders ingevoerd en vergrendeld.", true);
    return;
  }

  setSyncStatus("Tijd online opslaan");
  suppressRemoteRefresh = true;

  const shouldDelete = result.status === "time" && !Number.isFinite(result.seconds) && !result.rawInput;

  if (shouldDelete) {
    const { error } = await supabaseClient
      .from("scores")
      .delete()
      .eq("app_id", APP_INSTANCE_ID)
      .eq("team_id", teamId)
      .eq("game_id", gameId)
      .eq("created_by", state.auth.session.user.id);

    suppressRemoteRefresh = false;

    if (error) {
      setInputFeedback(error.message || "Kon tijd niet verwijderen.", true);
      setSyncStatus("Opslaan mislukt");
      return;
    }

    result.ownerId = null;
    result.ownerName = "";
    result.updatedAt = null;
    setSyncStatus("Wijziging opgeslagen");
    return;
  }

  const payload = {
    app_id: APP_INSTANCE_ID,
    team_id: teamId,
    game_id: gameId,
    raw_input: result.rawInput || "",
    status: result.status,
    seconds: Number.isFinite(result.seconds) ? result.seconds : null,
    created_by: result.ownerId || state.auth.session.user.id,
    created_by_name: result.ownerName || state.auth.currentUserName
  };

  const { error } = await supabaseClient
    .from("scores")
    .upsert(payload, { onConflict: "app_id,team_id,game_id" });

  suppressRemoteRefresh = false;

  if (error) {
    setInputFeedback(error.message || "Kon tijd niet online opslaan.", true);
    setSyncStatus("Opslaan mislukt");
    return;
  }

  result.ownerId = payload.created_by;
  result.ownerName = payload.created_by_name;
  result.updatedAt = new Date().toISOString();
  setSyncStatus("Wijziging opgeslagen");
}

async function syncAllScoresToRemote(clearFirst = false) {
  if (!supabaseClient || !state.auth.session?.user) {
    return;
  }

  if (clearFirst) {
    await supabaseClient.from("scores").delete().eq("app_id", APP_INSTANCE_ID);
  }

  for (const team of state.teams) {
    for (const game of state.games) {
      const result = getResult(team.id, game.id);
      if (!Number.isFinite(result.seconds) && result.status === "time" && !result.rawInput) {
        continue;
      }
      result.ownerId = state.auth.session.user.id;
      result.ownerName = state.auth.currentUserName;
      await persistScore(team.id, game.id);
    }
  }
}

function subscribeToRealtime() {
  if (!supabaseClient || realtimeChannel) {
    return;
  }

  realtimeChannel = supabaseClient
    .channel("score-sync")
    .on("postgres_changes", { event: "*", schema: "public", table: "scores" }, async () => {
      if (suppressRemoteRefresh) {
        return;
      }
      await loadRemoteState();
      renderAll();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "app_config" }, async () => {
      if (suppressRemoteRefresh) {
        return;
      }
      await loadRemoteState();
      renderAll();
    })
    .subscribe();
}

function unsubscribeRealtime() {
  if (!supabaseClient || !realtimeChannel) {
    return;
  }
  supabaseClient.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

async function applyTeamCount(nextCount) {
  if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 30) {
    setInputFeedback("Kies een geldig aantal groepjes tussen 1 en 30.", true);
    return;
  }

  const current = state.teams.length;
  if (nextCount > current) {
    for (let index = current; index < nextCount; index += 1) {
      state.teams.push({
        id: createId("team", index),
        name: `Groep ${index + 1}`
      });
    }
  } else if (nextCount < current) {
    state.teams = state.teams.slice(0, nextCount);
  }

  ensureResultsShape();
  setInputFeedback(`Aantal groepjes aangepast naar ${nextCount}.`);
  renderAll();
  await saveRemoteConfig();
}

async function applyGameCount(nextCount) {
  if (!Number.isInteger(nextCount) || nextCount < 1 || nextCount > 30) {
    setInputFeedback("Kies een geldig aantal spellen tussen 1 en 30.", true);
    return;
  }

  const current = state.games.length;
  if (nextCount > current) {
    for (let index = current; index < nextCount; index += 1) {
      state.games.push({
        id: createId("game", index),
        name: DEFAULT_GAMES[index] || `Spel ${index + 1}`
      });
    }
  } else if (nextCount < current) {
    state.games = state.games.slice(0, nextCount);
  }

  ensureResultsShape();
  setInputFeedback(`Aantal spellen aangepast naar ${nextCount}.`);
  renderAll();
  await saveRemoteConfig();
}

function renderTeamNameList() {
  elements.teamNameList.innerHTML = "";
  state.teams.forEach((team, index) => {
    const row = document.createElement("label");
    row.className = "name-row";
    row.innerHTML = `
      <span class="index-pill">${index + 1}</span>
      <input type="text" value="${escapeHtml(team.name)}" data-team-name="${team.id}" aria-label="Naam groep ${index + 1}">
    `;
    elements.teamNameList.appendChild(row);
  });

  elements.teamNameList.querySelectorAll("[data-team-name]").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const team = state.teams.find((item) => item.id === event.target.dataset.teamName);
      if (!team) {
        return;
      }
      team.name = event.target.value.trim() || "Naamloos groepje";
      renderAll();
      await saveRemoteConfig();
    });
  });
}

function renderGameNameList() {
  elements.gameNameList.innerHTML = "";
  state.games.forEach((game, index) => {
    const row = document.createElement("label");
    row.className = "name-row";
    row.innerHTML = `
      <span class="index-pill">${index + 1}</span>
      <input type="text" value="${escapeHtml(game.name)}" data-game-name="${game.id}" aria-label="Naam spel ${index + 1}">
    `;
    elements.gameNameList.appendChild(row);
  });

  elements.gameNameList.querySelectorAll("[data-game-name]").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const game = state.games.find((item) => item.id === event.target.dataset.gameName);
      if (!game) {
        return;
      }
      game.name = event.target.value.trim() || "Naamloos spel";
      renderAll();
      await saveRemoteConfig();
    });
  });
}

function renderInputCards() {
  const penaltiesByGame = getPenaltyBasePerGame();
  elements.inputTeamsContainer.innerHTML = "";

  state.teams.forEach((team) => {
    const teamCard = document.createElement("article");
    teamCard.className = "team-card";
    const teamSummary = getTeamProgressSummary(team.id);

    teamCard.innerHTML = `
      <div class="team-card-header">
        <div>
          <h3>${escapeHtml(team.name)}</h3>
          <p class="muted">Voer of wijzig de tijd per spel.</p>
        </div>
        <div class="mini-summary">${teamSummary}</div>
      </div>
      <div class="game-input-list"></div>
    `;

    const list = teamCard.querySelector(".game-input-list");

    state.games.forEach((game, index) => {
      const result = getResult(team.id, game.id);
      const penaltyBase = penaltiesByGame[game.id];
      const entryKey = `${team.id}::${game.id}`;
      const isExpanded = uiState.expandedEntryKey === entryKey;
      const displayParts = getDisplayParts(result);
      const canEdit = canEditResult(result);
      const row = document.createElement("div");
      row.className = `game-input-row ${isExpanded ? "expanded" : "collapsed"}`;
      row.innerHTML = `
        <button class="game-toggle-button" type="button" data-toggle-entry="${entryKey}" aria-expanded="${isExpanded ? "true" : "false"}">
          <div class="game-input-header">
            <div>
              <strong>${index + 1}. ${escapeHtml(game.name)}</strong>
              <div class="collapsed-preview">${escapeHtml(renderCollapsedPreview(result, penaltyBase))}</div>
            </div>
            <div class="toggle-meta">
              <span class="muted">${renderResultStateLabel(result, penaltyBase)}</span>
              <span class="toggle-icon">${isExpanded ? "-" : "+"}</span>
            </div>
          </div>
        </button>
        <div class="game-input-controls ${isExpanded ? "is-open" : ""}">
          <div class="time-composer" data-time-composer="${entryKey}">
            <div class="time-main-row">
              <div class="time-segment-group">
                <label class="field segment-field">
                  <span class="small-label">Min</span>
                  <input
                    type="number"
                    min="0"
                    inputmode="numeric"
                    value="${displayParts.minutes}"
                    data-minute-input="${entryKey}"
                    ${!canEdit || result.status === "dnf" ? "disabled" : ""}
                  >
                </label>
                <span class="time-separator">:</span>
                <label class="field segment-field">
                  <span class="small-label">Sec</span>
                  <input
                    type="number"
                    min="0"
                    inputmode="numeric"
                    value="${displayParts.seconds}"
                    data-second-input="${entryKey}"
                    ${!canEdit || result.status === "dnf" ? "disabled" : ""}
                  >
                </label>
              </div>
            </div>
            <label class="field quick-seconds-field">
              <span class="small-label">Of losse seconden</span>
              <input
                type="number"
                min="0"
                inputmode="numeric"
                placeholder="bijv. 84"
                value="${result.status === "time" && Number.isFinite(result.seconds) ? result.seconds : ""}"
                data-quick-seconds="${entryKey}"
                ${!canEdit || result.status === "dnf" ? "disabled" : ""}
              >
            </label>
          </div>
          <div class="action-row">
            <button type="button" class="secondary-button ghost-button" data-clear-time="${entryKey}" ${!canEdit || result.status === "dnf" ? "disabled" : ""}>Wis tijd</button>
          </div>
          <label class="checkbox-row">
            <input type="checkbox" data-dnf-input="${team.id}::${game.id}" ${result.status === "dnf" ? "checked" : ""} ${!canEdit ? "disabled" : ""}>
            <span>Niet gehaald</span>
          </label>
          <div class="hint-row">
            ${renderResultHints(result, penaltyBase, canEdit)}
          </div>
        </div>
      `;
      list.appendChild(row);
    });

    elements.inputTeamsContainer.appendChild(teamCard);
  });

  bindInputHandlers();
}

function bindInputHandlers() {
  elements.inputTeamsContainer.querySelectorAll("[data-toggle-entry]").forEach((button) => {
    button.addEventListener("click", handleEntryToggle);
  });

  elements.inputTeamsContainer.querySelectorAll("[data-dnf-input]").forEach((checkbox) => {
    checkbox.addEventListener("change", handleDnfToggle);
  });

  elements.inputTeamsContainer.querySelectorAll("[data-minute-input], [data-second-input]").forEach((input) => {
    input.addEventListener("change", handleClockPartsChange);
    input.addEventListener("blur", handleClockPartsChange);
  });

  elements.inputTeamsContainer.querySelectorAll("[data-quick-seconds]").forEach((input) => {
    input.addEventListener("change", handleQuickSecondsChange);
    input.addEventListener("blur", handleQuickSecondsChange);
  });

  elements.inputTeamsContainer.querySelectorAll("[data-clear-time]").forEach((button) => {
    button.addEventListener("click", handleClearTime);
  });
}

function handleEntryToggle(event) {
  const entryKey = event.currentTarget.dataset.toggleEntry;
  uiState.expandedEntryKey = uiState.expandedEntryKey === entryKey ? null : entryKey;
  renderInputCards();
}

async function handleClockPartsChange(event) {
  const entryKey = event.target.dataset.minuteInput || event.target.dataset.secondInput;
  const [teamId, gameId] = entryKey.split("::");
  if (!canEditResult(getResult(teamId, gameId))) {
    setInputFeedback("Deze tijd is vergrendeld voor jou.", true);
    return;
  }
  const composer = elements.inputTeamsContainer.querySelector(`[data-time-composer="${entryKey}"]`);
  const minuteInput = composer.querySelector(`[data-minute-input="${entryKey}"]`);
  const secondInput = composer.querySelector(`[data-second-input="${entryKey}"]`);
  const parsed = parseClockParts(minuteInput.value, secondInput.value);

  if (!parsed.valid) {
    applyParsedTimeResult(teamId, gameId, parsed);
    return;
  }

  if (!Number.isFinite(parsed.seconds)) {
    setResultFromSeconds(teamId, gameId, null);
    setInputFeedback("Leeg veld opgeslagen. Deze tijd telt nog niet mee.");
    renderAll();
    await persistScore(teamId, gameId);
    return;
  }

  setResultFromSeconds(teamId, gameId, parsed.seconds);
  setInputFeedback(`Tijd opgeslagen: ${formatSeconds(parsed.seconds)}.`);
  renderAll();
  await persistScore(teamId, gameId);
}

async function handleQuickSecondsChange(event) {
  const [teamId, gameId] = event.target.dataset.quickSeconds.split("::");
  const result = getResult(teamId, gameId);
  if (!canEditResult(result)) {
    setInputFeedback("Deze tijd is vergrendeld voor jou.", true);
    return;
  }
  const rawValue = event.target.value.trim();

  if (!rawValue) {
    result.seconds = null;
    result.rawInput = "";
    result.error = "";
    setInputFeedback("Leeg veld opgeslagen. Deze tijd telt nog niet mee.");
    renderAll();
    await persistScore(teamId, gameId);
    return;
  }

  const parsed = parseTimeInput(rawValue);
  await applyParsedTimeResult(teamId, gameId, parsed, rawValue);
}

async function handleClearTime(event) {
  const [teamId, gameId] = event.currentTarget.dataset.clearTime.split("::");
  const result = getResult(teamId, gameId);
  if (!canEditResult(result)) {
    setInputFeedback("Deze tijd is vergrendeld voor jou.", true);
    return;
  }
  result.seconds = null;
  result.rawInput = "";
  result.error = "";
  setInputFeedback("Tijd gewist.");
  renderAll();
  await persistScore(teamId, gameId);
}

async function applyParsedTimeResult(teamId, gameId, parsed, rawValue = "") {
  const result = getResult(teamId, gameId);
  if (!parsed.valid) {
    result.seconds = null;
    result.rawInput = rawValue;
    result.error = parsed.message;
    setInputFeedback(parsed.message, true);
    renderAll();
    return;
  }

  setResultFromSeconds(teamId, gameId, parsed.seconds);
  setInputFeedback(`Tijd opgeslagen: ${formatSeconds(parsed.seconds)}.`);
  renderAll();
  await persistScore(teamId, gameId);
}

async function handleDnfToggle(event) {
  const [teamId, gameId] = event.target.dataset.dnfInput.split("::");
  const result = getResult(teamId, gameId);
  if (!canEditResult(result)) {
    setInputFeedback("Deze tijd is vergrendeld voor jou.", true);
    event.target.checked = result.status === "dnf";
    return;
  }
  result.status = event.target.checked ? "dnf" : "time";
  result.error = "";
  setInputFeedback(event.target.checked ? "Gemarkeerd als niet gehaald." : "Niet gehaald uitgezet.");
  renderAll();
  await persistScore(teamId, gameId);
}

function parseTimeInput(value) {
  const text = value.trim();
  if (!text) {
    return { valid: false, message: "Voer een tijd in als mm:ss of seconden." };
  }

  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    return validateSeconds(seconds);
  }

  if (/^\d{1,2}:\d{1,2}$/.test(text)) {
    const [minutesText, secondsText] = text.split(":");
    const minutes = Number(minutesText);
    const secondsPart = Number(secondsText);
    if (secondsPart >= 60) {
      return { valid: false, message: "Bij mm:ss moet het seconden-deel lager zijn dan 60." };
    }
    return validateSeconds((minutes * 60) + secondsPart);
  }

  return { valid: false, message: "Ongeldige tijd. Gebruik mm:ss of alleen seconden." };
}

function parseClockParts(minutesValue, secondsValue) {
  const minutesText = minutesValue.trim();
  const secondsText = secondsValue.trim();

  if (!minutesText && !secondsText) {
    return { valid: true, seconds: null };
  }

  if ((minutesText && !/^\d+$/.test(minutesText)) || (secondsText && !/^\d+$/.test(secondsText))) {
    return { valid: false, message: "Gebruik alleen hele getallen voor minuten en seconden." };
  }

  const minutes = minutesText ? Number(minutesText) : 0;
  const seconds = secondsText ? Number(secondsText) : 0;
  return validateSeconds((minutes * 60) + seconds);
}

function validateSeconds(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return { valid: false, message: "De tijd moet een niet-negatief aantal seconden zijn." };
  }
  return { valid: true, seconds };
}

function getPenaltyBasePerGame() {
  const base = {};

  state.games.forEach((game) => {
    const validTimes = state.teams
      .map((team) => getResult(team.id, game.id))
      .filter((result) => result.status === "time" && Number.isFinite(result.seconds))
      .map((result) => result.seconds);

    base[game.id] = validTimes.length ? Math.max(...validTimes) : null;
  });

  return base;
}

function getEffectiveSeconds(teamId, gameId, penaltyBaseMap = getPenaltyBasePerGame()) {
  const result = getResult(teamId, gameId);
  if (result.status === "time") {
    return Number.isFinite(result.seconds) ? result.seconds : null;
  }

  if (!Number.isFinite(penaltyBaseMap[gameId])) {
    return null;
  }

  return penaltyBaseMap[gameId] + PENALTY_EXTRA_SECONDS;
}

function getResult(teamId, gameId) {
  ensureResultsShape();
  return state.results[teamId][gameId];
}

function getTeamProgressSummary(teamId) {
  const resolvedCount = state.games.filter((game) => Number.isFinite(getEffectiveSeconds(teamId, game.id))).length;
  const dnfCount = state.games.filter((game) => getResult(teamId, game.id).status === "dnf").length;
  return `${resolvedCount}/${state.games.length} verwerkt${dnfCount ? `<br>${dnfCount} niet gehaald` : ""}`;
}

function getDisplayParts(result) {
  if (!Number.isFinite(result.seconds) || result.status === "dnf") {
    return { minutes: "", seconds: "" };
  }

  const minutes = Math.floor(result.seconds / 60);
  const seconds = result.seconds % 60;
  return {
    minutes: String(minutes),
    seconds: String(seconds).padStart(2, "0")
  };
}

function canEditResult(result) {
  if (!result.ownerId) {
    return true;
  }
  return result.ownerId === state.auth.session?.user?.id;
}

function setResultFromSeconds(teamId, gameId, seconds) {
  const result = getResult(teamId, gameId);
  if (!Number.isFinite(seconds)) {
    result.seconds = null;
    result.rawInput = "";
    result.error = "";
    return;
  }

  result.status = "time";
  result.seconds = seconds;
  result.rawInput = formatSeconds(seconds);
  result.ownerId = result.ownerId || state.auth.session?.user?.id || null;
  result.ownerName = result.ownerName || state.auth.currentUserName || "";
  result.updatedAt = new Date().toISOString();
  result.error = "";
}

function renderResultStateLabel(result, penaltyBase) {
  if (result.error) {
    return "Controleer invoer";
  }

  if (result.status === "dnf") {
    return Number.isFinite(penaltyBase)
      ? `Straf: ${formatSeconds(penaltyBase + PENALTY_EXTRA_SECONDS)}`
      : "Wacht op eerste geldige tijd";
  }

  if (Number.isFinite(result.seconds)) {
    return `Opgeslagen: ${formatSeconds(result.seconds)}`;
  }

  return "Nog geen tijd";
}

function renderCollapsedPreview(result, penaltyBase) {
  if (result.status === "dnf") {
    return Number.isFinite(penaltyBase)
      ? `Niet gehaald, straf ${formatSeconds(penaltyBase + PENALTY_EXTRA_SECONDS)}`
      : "Niet gehaald, nog geen straf";
  }

  if (Number.isFinite(result.seconds)) {
    return `Tijd klaar op ${formatSeconds(result.seconds)}`;
  }

  if (result.error) {
    return "Controleer de invoer";
  }

  return "Tik om tijd in te voeren";
}

function renderResultHints(result, penaltyBase, canEdit = true) {
  const hints = [];

  if (result.ownerName) {
    hints.push(`<span class="hint-chip locked">Ingevoerd door ${escapeHtml(result.ownerName)}</span>`);
  }

  if (!canEdit && result.ownerName) {
    hints.push(`<span class="hint-chip locked">Alleen ${escapeHtml(result.ownerName)} kan dit wijzigen</span>`);
  }

  if (result.error) {
    hints.push(`<span class="hint-chip warning">${escapeHtml(result.error)}</span>`);
  }

  if (result.status === "dnf") {
    hints.push(`<span class="hint-chip warning">Oorspronkelijk niet gehaald</span>`);
    if (Number.isFinite(penaltyBase)) {
      hints.push(`<span class="hint-chip">Langzaamste geldige tijd + ${PENALTY_EXTRA_SECONDS}s = ${formatSeconds(penaltyBase + PENALTY_EXTRA_SECONDS)}</span>`);
    } else {
      hints.push(`<span class="hint-chip">Nog geen straf, want er is nog geen geldige tijd.</span>`);
    }
  } else if (Number.isFinite(result.seconds)) {
    hints.push(`<span class="hint-chip">Opslag in seconden: ${result.seconds}s</span>`);
  } else {
    hints.push(`<span class="hint-chip">Nog niet ingevuld</span>`);
  }

  return hints.join("");
}

function computeGameRanking(gameId) {
  const penaltyBaseMap = getPenaltyBasePerGame();
  const entries = state.teams.map((team) => {
    const result = getResult(team.id, gameId);
    const effectiveSeconds = getEffectiveSeconds(team.id, gameId, penaltyBaseMap);
    return {
      teamId: team.id,
      teamName: team.name,
      effectiveSeconds,
      rawSeconds: result.seconds,
      status: result.status,
      originalInput: result.rawInput
    };
  });

  const resolved = entries.filter((entry) => Number.isFinite(entry.effectiveSeconds));
  const unresolved = entries.filter((entry) => !Number.isFinite(entry.effectiveSeconds));

  resolved.sort((left, right) => {
    if (left.effectiveSeconds !== right.effectiveSeconds) {
      return left.effectiveSeconds - right.effectiveSeconds;
    }
    return left.teamName.localeCompare(right.teamName, "nl");
  });

  assignRanks(resolved, (entry) => entry.effectiveSeconds);

  unresolved.forEach((entry) => {
    entry.rank = null;
  });

  return { resolved, unresolved, all: [...resolved, ...unresolved] };
}

function assignRanks(items, valueAccessor) {
  let displayRank = 0;
  let previousValue = null;

  items.forEach((item, index) => {
    const value = valueAccessor(item);
    if (previousValue === null || value !== previousValue) {
      displayRank = index + 1;
      previousValue = value;
    }
    item.rank = displayRank;
  });
}

function computeLeaderboards() {
  const penaltyBaseMap = getPenaltyBasePerGame();
  const wins = Object.fromEntries(state.teams.map((team) => [team.id, 0]));
  const points = Object.fromEntries(state.teams.map((team) => [team.id, 0]));

  state.games.forEach((game) => {
    const ranking = computeGameRanking(game.id).resolved;
    if (!ranking.length) {
      return;
    }

    const winningTime = ranking[0].effectiveSeconds;
    ranking
      .filter((entry) => entry.effectiveSeconds === winningTime)
      .forEach((entry) => {
        wins[entry.teamId] += 1;
      });

    ranking.forEach((entry) => {
      const score = Math.max(state.teams.length - entry.rank + 1, 0);
      points[entry.teamId] += score;
    });
  });

  const totals = state.teams.map((team) => {
    let total = 0;
    let resolved = 0;

    state.games.forEach((game) => {
      const effective = getEffectiveSeconds(team.id, game.id, penaltyBaseMap);
      if (Number.isFinite(effective)) {
        total += effective;
        resolved += 1;
      }
    });

    return {
      teamId: team.id,
      teamName: team.name,
      totalSeconds: total,
      resolved,
      missing: state.games.length - resolved,
      complete: resolved === state.games.length
    };
  });

  totals.sort((left, right) => {
    if (left.complete !== right.complete) {
      return left.complete ? -1 : 1;
    }
    if (left.totalSeconds !== right.totalSeconds) {
      return left.totalSeconds - right.totalSeconds;
    }
    if (left.missing !== right.missing) {
      return left.missing - right.missing;
    }
    return left.teamName.localeCompare(right.teamName, "nl");
  });
  assignRanks(totals, (entry) => `${entry.complete ? 1 : 0}-${entry.totalSeconds}-${entry.missing}`);

  const winsBoard = state.teams.map((team) => ({
    teamId: team.id,
    teamName: team.name,
    wins: wins[team.id]
  })).sort((left, right) => {
    if (left.wins !== right.wins) {
      return right.wins - left.wins;
    }
    return left.teamName.localeCompare(right.teamName, "nl");
  });
  assignRanks(winsBoard, (entry) => -entry.wins);

  const pointsBoard = state.teams.map((team) => ({
    teamId: team.id,
    teamName: team.name,
    points: points[team.id]
  })).sort((left, right) => {
    if (left.points !== right.points) {
      return right.points - left.points;
    }
    return left.teamName.localeCompare(right.teamName, "nl");
  });
  assignRanks(pointsBoard, (entry) => -entry.points);

  return { totals, winsBoard, pointsBoard };
}

function renderLeaderboards() {
  const { totals, winsBoard, pointsBoard } = computeLeaderboards();
  renderLeaderboardHighlights(totals, winsBoard, pointsBoard);

  renderRankingList(elements.totalLeaderboard, totals, (entry) =>
    entry.complete
      ? `${formatSeconds(entry.totalSeconds)} totaal`
      : `${formatSeconds(entry.totalSeconds)} bekend, ${entry.missing} open`
  );

  renderRankingList(elements.winsLeaderboard, winsBoard, (entry) => `${entry.wins} gewonnen spellen`);
  renderRankingList(elements.pointsLeaderboard, pointsBoard, (entry) => `${entry.points} punten`);
  renderLeaderboardCharts(totals, winsBoard, pointsBoard);
  renderTimesOverview();
}

function renderRankingList(container, items, valueFormatter) {
  container.innerHTML = "";
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">Nog geen gegevens beschikbaar.</div>`;
    return;
  }

  items.forEach((entry, index) => {
    const meter = renderRankingMeter(entry, items);
    const item = document.createElement("div");
    item.className = `ranking-item ${index === 0 ? "top-1" : index === 1 ? "top-2" : index === 2 ? "top-3" : ""}`;
    item.innerHTML = `
      <div class="rank-badge">#${entry.rank || "-"}</div>
      <div class="ranking-meta">
        <strong>${escapeHtml(entry.teamName)}</strong>
        <small>${renderSubMeta(entry)}</small>
        ${meter}
      </div>
      <div class="ranking-value">${escapeHtml(valueFormatter(entry))}</div>
    `;
    container.appendChild(item);
  });
}

function renderLeaderboardHighlights(totals, winsBoard, pointsBoard) {
  const resolvedTimes = totals.filter((entry) => entry.complete);
  const fastestTeam = totals[0];
  const strongestWinner = winsBoard[0];
  const pointsLeader = pointsBoard[0];
  const completionCount = totals.filter((entry) => entry.complete).length;

  const cards = [
    {
      label: "Leider totaaltijd",
      value: fastestTeam ? fastestTeam.teamName : "Nog niemand",
      detail: fastestTeam ? (fastestTeam.complete ? formatSeconds(fastestTeam.totalSeconds) : `${fastestTeam.resolved}/${state.games.length} verwerkt`) : "Wacht op tijden",
      tone: "sun"
    },
    {
      label: "Meeste wins",
      value: strongestWinner ? strongestWinner.teamName : "Nog niemand",
      detail: strongestWinner ? `${strongestWinner.wins} gewonnen spellen` : "Wacht op tijden",
      tone: "forest"
    },
    {
      label: "Puntenleider",
      value: pointsLeader ? pointsLeader.teamName : "Nog niemand",
      detail: pointsLeader ? `${pointsLeader.points} punten` : "Wacht op tijden",
      tone: "sky"
    },
    {
      label: "Volledig ingevuld",
      value: `${completionCount}/${state.teams.length}`,
      detail: resolvedTimes.length ? "teams met alle tijden compleet" : "nog geen compleet team",
      tone: "sand"
    }
  ];

  elements.leaderboardHighlights.innerHTML = cards.map((card) => `
    <article class="insight-card ${card.tone}">
      <span class="insight-label">${escapeHtml(card.label)}</span>
      <strong class="insight-value">${escapeHtml(card.value)}</strong>
      <span class="insight-detail">${escapeHtml(card.detail)}</span>
    </article>
  `).join("");
}

function renderLeaderboardCharts(totals, winsBoard, pointsBoard) {
  const chartBlocks = [
    {
      title: "Totaaltijd",
      subtitle: "Korter is beter",
      items: totals,
      formatter: (entry) => entry.complete ? formatSeconds(entry.totalSeconds) : `${formatSeconds(entry.totalSeconds)} bekend`,
      widthResolver: (entry, all) => {
        const resolved = all.filter((item) => item.complete);
        if (!resolved.length) {
          return 20;
        }
        const max = Math.max(...resolved.map((item) => item.totalSeconds), 1);
        const value = entry.complete ? entry.totalSeconds : max * 1.08;
        return Math.max(18, Math.round((1 - (value / (max * 1.12))) * 100));
      }
    },
    {
      title: "Gewonnen spellen",
      subtitle: "Meer is beter",
      items: winsBoard,
      formatter: (entry) => `${entry.wins} wins`,
      widthResolver: (entry, all) => {
        const max = Math.max(...all.map((item) => item.wins), 1);
        return Math.max(18, Math.round((entry.wins / max) * 100));
      }
    },
    {
      title: "Punten",
      subtitle: "Meer is beter",
      items: pointsBoard,
      formatter: (entry) => `${entry.points} punten`,
      widthResolver: (entry, all) => {
        const max = Math.max(...all.map((item) => item.points), 1);
        return Math.max(18, Math.round((entry.points / max) * 100));
      }
    }
  ];

  elements.leaderboardCharts.innerHTML = chartBlocks.map((chart) => `
    <section class="chart-card">
      <div class="chart-header">
        <h3>${escapeHtml(chart.title)}</h3>
        <p>${escapeHtml(chart.subtitle)}</p>
      </div>
      <div class="chart-list">
        ${chart.items.map((entry, index) => `
          <div class="chart-row">
            <div class="chart-label-row">
              <span class="chart-label">${index + 1}. ${escapeHtml(entry.teamName)}</span>
              <span class="chart-value">${escapeHtml(chart.formatter(entry))}</span>
            </div>
            <div class="chart-track">
              <div class="chart-fill rank-${Math.min(index + 1, 4)}" style="width: ${chart.widthResolver(entry, chart.items)}%"></div>
            </div>
          </div>
        `).join("")}
      </div>
    </section>
  `).join("");
}

function renderRankingMeter(entry, items) {
  let percent = 24;

  if (Object.hasOwn(entry, "points")) {
    const max = Math.max(...items.map((item) => item.points), 1);
    percent = Math.max(18, Math.round((entry.points / max) * 100));
  } else if (Object.hasOwn(entry, "wins")) {
    const max = Math.max(...items.map((item) => item.wins), 1);
    percent = Math.max(18, Math.round((entry.wins / max) * 100));
  } else if (Object.hasOwn(entry, "totalSeconds")) {
    const completeItems = items.filter((item) => item.complete);
    const max = Math.max(...(completeItems.length ? completeItems : items).map((item) => item.totalSeconds || 0), 1);
    const value = entry.totalSeconds || 0;
    percent = Math.max(18, Math.round((1 - (value / (max * 1.1))) * 100));
  }

  return `
    <div class="mini-meter">
      <div class="mini-meter-fill" style="width: ${percent}%"></div>
    </div>
  `;
}

function renderSubMeta(entry) {
  if (Object.hasOwn(entry, "missing")) {
    return entry.complete ? "Alle spellen verwerkt" : `${entry.resolved}/${state.games.length} tijden verwerkt`;
  }
  return "Automatisch herberekend";
}

function renderTimesOverview() {
  const penaltyBaseMap = getPenaltyBasePerGame();
  const header = `
    <thead>
      <tr>
        <th>Team</th>
        ${state.games.map((game) => `<th>${escapeHtml(game.name)}</th>`).join("")}
      </tr>
    </thead>
  `;

  const rows = state.teams.map((team) => {
    const cells = state.games.map((game) => {
      const result = getResult(team.id, game.id);
      const effective = getEffectiveSeconds(team.id, game.id, penaltyBaseMap);
      return `<td>${escapeHtml(formatCellValue(result, effective, penaltyBaseMap[game.id]))}</td>`;
    }).join("");

    return `<tr><td><strong>${escapeHtml(team.name)}</strong></td>${cells}</tr>`;
  }).join("");

  elements.timesOverviewTable.innerHTML = `${header}<tbody>${rows}</tbody>`;
}

function formatCellValue(result, effective, penaltyBase) {
  if (result.status === "dnf") {
    if (Number.isFinite(effective)) {
      return `Niet gehaald -> straf ${formatSeconds(effective)}`;
    }
    if (Number.isFinite(penaltyBase)) {
      return `Niet gehaald -> wacht op straf`;
    }
    return "Niet gehaald";
  }

  if (Number.isFinite(result.seconds)) {
    return formatSeconds(result.seconds);
  }

  if (result.error) {
    return `Fout: ${result.error}`;
  }

  return "Nog leeg";
}

function renderPerGame() {
  elements.perGameContainer.innerHTML = "";

  state.games.forEach((game, index) => {
    const ranking = computeGameRanking(game.id);
    const winnerTime = ranking.resolved[0]?.effectiveSeconds;
    const winnerNames = ranking.resolved
      .filter((entry) => entry.effectiveSeconds === winnerTime)
      .map((entry) => entry.teamName);

    const card = document.createElement("article");
    card.className = `card ${winnerNames.length ? "winner-card" : ""}`;
    card.innerHTML = `
      <div class="section-heading">
        <div>
          <h2>${index + 1}. ${escapeHtml(game.name)}</h2>
          <p>${winnerNames.length ? `Winnaar: ${escapeHtml(winnerNames.join(", "))}` : "Nog geen winnaar bekend"}</p>
        </div>
        <div>${winnerNames.length ? `<span class="winner-strip">Snelste tijd: ${formatSeconds(winnerTime)}</span>` : ""}</div>
      </div>
      <div class="ranking-list">
        ${ranking.resolved.length
          ? ranking.resolved.map((entry, resolvedIndex) => `
            <div class="ranking-item ${resolvedIndex === 0 ? "top-1" : resolvedIndex === 1 ? "top-2" : resolvedIndex === 2 ? "top-3" : ""}">
              <div class="rank-badge">#${entry.rank}</div>
              <div class="ranking-meta">
                <strong>${escapeHtml(entry.teamName)}</strong>
                <small>${entry.status === "dnf" ? "Oorspronkelijk niet gehaald" : "Geldige tijd"}</small>
              </div>
              <div class="ranking-value">${formatSeconds(entry.effectiveSeconds)}</div>
            </div>
          `).join("")
          : `<div class="empty-state">Voor dit spel is nog geen verwerkte tijd beschikbaar.</div>`}
        ${ranking.unresolved.length ? `
          <div class="empty-state">
            Nog open: ${escapeHtml(ranking.unresolved.map((entry) => entry.teamName).join(", "))}
          </div>
        ` : ""}
      </div>
    `;
    elements.perGameContainer.appendChild(card);
  });
}

function renderExportPreview() {
  const { totals, winsBoard, pointsBoard } = computeLeaderboards();
  const winnerRows = state.games.map((game) => {
    const ranking = computeGameRanking(game.id).resolved;
    if (!ranking.length) {
      return {
        gameName: game.name,
        winners: "Nog geen winnaar",
        time: "-"
      };
    }
    const winners = ranking.filter((entry) => entry.effectiveSeconds === ranking[0].effectiveSeconds);
    return {
      gameName: game.name,
      winners: winners.map((entry) => entry.teamName).join(", "),
      time: formatSeconds(ranking[0].effectiveSeconds)
    };
  });

  renderExportSummary(totals, winsBoard, pointsBoard, winnerRows);

  const previewBlocks = [
    {
      title: "Voorblad",
      body: `
        <div class="export-highlight-panel">
          <div>
            <span class="export-kicker">Rapporttitel</span>
            <strong>Scouting score overzicht</strong>
          </div>
          <div>
            <span class="export-kicker">Inhoud</span>
            <p>Teams, spellen, alle tijden, klassementen en winnaars per spel.</p>
          </div>
        </div>
      `
    },
    {
      title: "Teams en spellen",
      body: `
        <div class="export-columns">
          <div class="export-mini-card">
            <h4>Teams</h4>
            <ol class="list-inline">${state.teams.map((team) => `<li>${escapeHtml(team.name)}</li>`).join("")}</ol>
          </div>
          <div class="export-mini-card">
            <h4>Spellen</h4>
            <ol class="list-inline">${state.games.map((game) => `<li>${escapeHtml(game.name)}</li>`).join("")}</ol>
          </div>
        </div>
      `
    },
    {
      title: "Klassementen",
      body: `
        <div class="export-mini-card">
          <h4>Top 3 totaaltijd</h4>
          <div class="export-podium-list">${renderPreviewRankingRows(totals.slice(0, 3), (entry) => entry.complete ? formatSeconds(entry.totalSeconds) : `${entry.resolved}/${state.games.length} verwerkt`)}</div>
        </div>
        <div class="export-mini-card">
          <h4>Top 3 punten</h4>
          <div class="export-podium-list">${renderPreviewRankingRows(pointsBoard.slice(0, 3), (entry) => `${entry.points} punten`)}</div>
        </div>
      `
    },
    {
      title: "Winnaars per spel",
      body: `
        <div class="winner-preview-grid">
          ${winnerRows.map((row) => `
            <div class="winner-preview-card">
              <strong>${escapeHtml(row.gameName)}</strong>
              <span>${escapeHtml(row.winners)}</span>
              <small>${escapeHtml(row.time)}</small>
            </div>
          `).join("")}
        </div>
      `
    }
  ];

  elements.exportPreview.innerHTML = previewBlocks.map((block) => `
    <div class="export-block">
      <h3>${block.title}</h3>
      ${block.body}
    </div>
  `).join("");
}

function renderExportSummary(totals, winsBoard, pointsBoard, winnerRows) {
  const summaries = [
    {
      label: "Rapportsecties",
      value: "5",
      detail: "voorblad, teams, tijden, klassementen en winnaars"
    },
    {
      label: "Totaaltijd leider",
      value: totals[0] ? totals[0].teamName : "Nog onbekend",
      detail: totals[0] ? (totals[0].complete ? formatSeconds(totals[0].totalSeconds) : "nog niet compleet") : "-"
    },
    {
      label: "Puntenleider",
      value: pointsBoard[0] ? pointsBoard[0].teamName : "Nog onbekend",
      detail: pointsBoard[0] ? `${pointsBoard[0].points} punten` : "-"
    },
    {
      label: "Spelwinnaars bekend",
      value: `${winnerRows.filter((row) => row.time !== "-").length}/${state.games.length}`,
      detail: "spellen met een berekende winnaar"
    }
  ];

  elements.exportSummary.innerHTML = summaries.map((summary) => `
    <div class="export-summary-card">
      <span class="insight-label">${escapeHtml(summary.label)}</span>
      <strong class="insight-value">${escapeHtml(summary.value)}</strong>
      <span class="insight-detail">${escapeHtml(summary.detail)}</span>
    </div>
  `).join("");
}

function renderPreviewRankingRows(items, valueFormatter) {
  return items.map((entry, index) => `
    <div class="preview-rank-row rank-${index + 1}">
      <span class="preview-rank-badge">#${entry.rank}</span>
      <div>
        <strong>${escapeHtml(entry.teamName)}</strong>
        <small>${escapeHtml(valueFormatter(entry))}</small>
      </div>
    </div>
  `).join("");
}

function exportToPdf() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    elements.exportFeedback.textContent = "PDF-bibliotheek is niet geladen. Controleer internetverbinding of herlaad de pagina.";
    elements.exportFeedback.classList.add("error");
    return;
  }

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const margin = 34;
  let currentY = 42;

  const penaltyBaseMap = getPenaltyBasePerGame();
  const leaderboards = computeLeaderboards();

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(20);
  pdf.text("Scouting score overzicht", margin, currentY);
  currentY += 22;

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.text(`Teams: ${state.teams.length} | Spellen: ${state.games.length} | Strafregel: langzaamste geldige tijd + ${PENALTY_EXTRA_SECONDS}s`, margin, currentY);
  currentY += 24;

  currentY = addSimpleListSection(pdf, "Teams", state.teams.map((team, index) => `${index + 1}. ${team.name}`), currentY, margin);
  currentY = addSimpleListSection(pdf, "Spellen", state.games.map((game, index) => `${index + 1}. ${game.name}`), currentY, margin);

  currentY = addTableSection(pdf, "Snelste totaaltijd", ["Plek", "Team", "Tijd"], leaderboards.totals.map((entry) => [
    entry.rank,
    entry.teamName,
    entry.complete ? formatSeconds(entry.totalSeconds) : `${formatSeconds(entry.totalSeconds)} (${entry.missing} open)`
  ]), currentY, margin);

  currentY = addTableSection(pdf, "Meeste spellen gewonnen", ["Plek", "Team", "Gewonnen"], leaderboards.winsBoard.map((entry) => [
    entry.rank,
    entry.teamName,
    entry.wins
  ]), currentY, margin);

  currentY = addTableSection(pdf, "Puntenklassement", ["Plek", "Team", "Punten"], leaderboards.pointsBoard.map((entry) => [
    entry.rank,
    entry.teamName,
    entry.points
  ]), currentY, margin);

  currentY = addTableSection(pdf, "Alle tijden", ["Team", ...state.games.map((game) => game.name)], state.teams.map((team) => [
    team.name,
    ...state.games.map((game) => {
      const result = getResult(team.id, game.id);
      const effective = getEffectiveSeconds(team.id, game.id, penaltyBaseMap);
      return formatCellValue(result, effective, penaltyBaseMap[game.id]);
    })
  ]), currentY, margin);

  state.games.forEach((game, index) => {
    const ranking = computeGameRanking(game.id).resolved;
    const rows = ranking.length
      ? ranking.map((entry) => [entry.rank, entry.teamName, formatSeconds(entry.effectiveSeconds), entry.status === "dnf" ? "Niet gehaald" : "Normaal"])
      : [["-", "Nog geen verwerkte tijden", "-", "-"]];
    currentY = addTableSection(pdf, `Spel ${index + 1}: ${game.name}`, ["Plek", "Team", "Tijd", "Status"], rows, currentY, margin);
  });

  pdf.save("scouting-score-overzicht.pdf");
  elements.exportFeedback.textContent = "PDF geëxporteerd als scouting-score-overzicht.pdf.";
  elements.exportFeedback.classList.remove("error");
}

function addSimpleListSection(pdf, title, items, currentY, margin) {
  const pageHeight = pdf.internal.pageSize.getHeight();
  if (currentY > pageHeight - 120) {
    pdf.addPage();
    currentY = 42;
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(title, margin, currentY);
  currentY += 14;

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  items.forEach((item) => {
    if (currentY > pageHeight - 50) {
      pdf.addPage();
      currentY = 42;
    }
    pdf.text(item, margin + 6, currentY);
    currentY += 14;
  });

  return currentY + 10;
}

function addTableSection(pdf, title, head, body, currentY, margin) {
  const pageHeight = pdf.internal.pageSize.getHeight();
  if (currentY > pageHeight - 140) {
    pdf.addPage();
    currentY = 42;
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(14);
  pdf.text(title, margin, currentY);
  currentY += 10;

  pdf.autoTable({
    startY: currentY,
    head: [head],
    body,
    margin: { left: margin, right: margin },
    styles: {
      fontSize: 8.5,
      cellPadding: 4
    },
    headStyles: {
      fillColor: [47, 107, 61]
    },
    alternateRowStyles: {
      fillColor: [247, 241, 223]
    }
  });

  return pdf.lastAutoTable.finalY + 18;
}

function loadSampleData() {
  state.teams.forEach((team, teamIndex) => {
    state.games.forEach((game, gameIndex) => {
      const result = getResult(team.id, game.id);
      const seed = 45 + (teamIndex * 6) + (gameIndex * 4);

      if ((teamIndex + gameIndex) % 9 === 0) {
        result.status = "dnf";
        result.rawInput = "";
        result.seconds = null;
        result.error = "";
      } else {
        result.status = "time";
        result.seconds = seed;
        result.rawInput = String(seed);
        result.error = "";
      }
    });
  });

  setInputFeedback("Voorbeelddata geladen.");
  renderAll();
  syncAllScoresToRemote();
}

function loadRandomData() {
  state.teams.forEach((team, teamIndex) => {
    state.games.forEach((game, gameIndex) => {
      const result = getResult(team.id, game.id);
      const shouldBeDnf = Math.random() < 0.14;

      if (shouldBeDnf) {
        result.status = "dnf";
        result.rawInput = "";
        result.seconds = null;
        result.error = "";
        return;
      }

      const baseSeconds = 50 + (gameIndex * 7) + (teamIndex * 5);
      const variation = Math.floor(Math.random() * 55);
      const totalSeconds = baseSeconds + variation;
      result.status = "time";
      result.seconds = totalSeconds;
      result.rawInput = formatSeconds(totalSeconds);
      result.error = "";
    });
  });

  setInputFeedback("Willekeurige voorbeelddata geladen.");
}

function resetAllData() {
  const confirmed = window.confirm("Weet je zeker dat je alle gegevens wilt wissen?");
  if (!confirmed) {
    return;
  }

  const fresh = createDefaultState();
  state.teams = fresh.teams;
  state.games = fresh.games;
  state.results = fresh.results;
  setInputFeedback("Alles is teruggezet naar de standaardinstellingen.");
  renderAll();
  saveRemoteConfig();
  syncAllScoresToRemote(true);
}

function setInputFeedback(message, isError = false) {
  elements.inputFeedback.textContent = message;
  elements.inputFeedback.classList.toggle("error", isError);
}

function formatSeconds(totalSeconds) {
  if (!Number.isFinite(totalSeconds)) {
    return "-";
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
