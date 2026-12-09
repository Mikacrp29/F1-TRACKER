const BASE = "https://api.jolpi.ca/ergast/f1";

const get = async (path) => {
  const r = await fetch(`${BASE}${path}`);
  if (!r.ok) throw new Error(`API ${r.status}`);
  return (await r.json()).MRData;
};

const COUNTRY_FLAG = {
  Australia:"🇦🇺", China:"🇨🇳", Japan:"🇯🇵", USA:"🇺🇸", "United States":"🇺🇸", Canada:"🇨🇦",
  Monaco:"🇲🇨", Spain:"🇪🇸", Austria:"🇦🇹", UK:"🇬🇧", Belgium:"🇧🇪", Hungary:"🇭🇺",
  Netherlands:"🇳🇱", Italy:"🇮🇹", Singapore:"🇸🇬", Azerbaijan:"🇦🇿", Mexico:"🇲🇽",
  Brazil:"🇧🇷", Qatar:"🇶🇦", UAE:"🇦🇪", Bahrain:"🇧🇭", "Saudi Arabia":"🇸🇦",
};
const NAT_FLAG = {
  British:"🇬🇧", Italian:"🇮🇹", Dutch:"🇳🇱", Monegasque:"🇲🇨", Australian:"🇦🇺", French:"🇫🇷",
  Spanish:"🇪🇸", German:"🇩🇪", Thai:"🇹🇭", Canadian:"🇨🇦", Mexican:"🇲🇽", Finnish:"🇫🇮",
  Japanese:"🇯🇵", Brazilian:"🇧🇷", Argentine:"🇦🇷", "New Zealander":"🇳🇿", Swedish:"🇸🇪",
  Chinese:"🇨🇳", Danish:"🇩🇰", American:"🇺🇸",
};
const TEAM_COLOR = {
  mercedes:"#27F4D2", ferrari:"#E8002D", mclaren:"#FF8000", red_bull:"#3671C6",
  alpine:"#0093CC", rb:"#6692FF", racing_bulls:"#6692FF", haas:"#B6BABD",
  williams:"#64C4FF", audi:"#f50537", sauber:"#f50537", cadillac:"#aa1111",
  aston_martin:"#358C75",
};
const colorOf = (id) => TEAM_COLOR[id] || "#888888";
const gpName = (r) => r.raceName.replace("Grand Prix", "GP");
const toISO = (o) => (o ? `${o.date}T${o.time || "12:00:00Z"}` : null);

// ── Calendrier ──
const raceOver = (g) => Date.now() > new Date(g.sessions.race).getTime() + 7200000;

export async function fetchSeasonCalendar(season) {
  const d = await get(`/${season}.json?limit=100`);
  return d.RaceTable.Races.map((r) => {
    const sessions = {};
    const add = (k, o) => { if (o) sessions[k] = toISO(o); };
    add("fp1", r.FirstPractice);
    add("fp2", r.SecondPractice);
    add("fp3", r.ThirdPractice);
    add("sprintQ", r.SprintQualifying || r.SprintShootout);
    add("sprint", r.Sprint);
    add("quali", r.Qualifying);
    sessions.race = toISO(r);
    return {
      round: +r.round,
      name: gpName(r),
      circuit: r.Circuit.circuitName,
      city: r.Circuit.Location.locality,
      country: r.Circuit.Location.country,
      flag: COUNTRY_FLAG[r.Circuit.Location.country] || "🏁",
      hasSprint: !!r.Sprint,
      sessions,
    };
  });
}

// ── Secours : 1er GP de la saison suivante, tant que Jolpica n'a pas publié son calendrier ──
// (source : horaires officiels 2027 publiés par la F1 — course à 18h00 locales = 15h00 UTC)
// À mettre à jour chaque fin de saison, ou à laisser : il est ignoré dès que l'API publie la saison.
export const NEXT_OPENER = {
  season: 2027, round: 1, name: "Bahrain GP", circuit: "Bahrain International Circuit",
  city: "Sakhir", country: "Bahrain", flag: COUNTRY_FLAG.Bahrain, hasSprint: true,
  sessions: { race: "2027-03-14T15:00:00Z" },
};

// Saison à afficher : celle de l'année en cours tant qu'il reste un GP à courir.
// Une fois la saison terminée, on passe au calendrier de l'année suivante dès que l'API le publie.
// Les classements et résultats restent ceux de la dernière saison commencée.
export async function fetchCalendar() {
  const year = new Date().getFullYear();
  let cal = [];
  try { cal = await fetchSeasonCalendar(year); } catch (e) { console.warn("Calendrier", year, e); }
  if (!cal.length || cal.every(raceOver)) {
    try {
      const next = await fetchSeasonCalendar(year + 1);
      if (next.length) {
        // en janvier, la saison précédente peut ne pas encore être "l'année en cours"
        const prev = cal.length ? cal : await fetchSeasonCalendar(year - 1).catch(() => []);
        return { season: year + 1, cal: next, statsSeason: prev.length ? year : year + 1, statsCal: prev.length ? prev : next };
      }
    } catch (e) { console.warn("Calendrier", year + 1, e); }
  }
  // saison terminée et calendrier suivant pas encore dans l'API : décompte vers le 1er GP connu
  if (cal.length && cal.every(raceOver) && NEXT_OPENER.season === year + 1 && !raceOver(NEXT_OPENER)) {
    const { season, ...opener } = NEXT_OPENER;
    return { season, cal: [opener], statsSeason: year, statsCal: cal };
  }
  if (!cal.length) {
    // tout début d'année : le calendrier de l'année n'est pas encore publié
    const prev = await fetchSeasonCalendar(year - 1);
    return { season: year - 1, cal: prev, statsSeason: year - 1, statsCal: prev };
  }
  // la nouvelle saison n'a pas encore commencé : classements de la saison précédente
  if (!cal.some(raceOver)) {
    const prev = await fetchSeasonCalendar(year - 1).catch(() => []);
    if (prev.length) return { season: year, cal, statsSeason: year - 1, statsCal: prev };
  }
  return { season: year, cal, statsSeason: year, statsCal: cal };
}

// ── Classements ──
export async function fetchDrivers(season) {
  const d = await get(`/${season}/driverStandings.json`);
  const list = d.StandingsTable.StandingsLists[0]?.DriverStandings || [];
  return list.map((s) => ({
    pos: +s.position,
    name: `${s.Driver.givenName} ${s.Driver.familyName}`,
    short: s.Driver.code,
    team: s.Constructors[0]?.name || "",
    flag: NAT_FLAG[s.Driver.nationality] || "🏁",
    pts: +s.points,
    wins: +s.wins,
    color: colorOf(s.Constructors[0]?.constructorId),
  }));
}

export async function fetchConstructors(season) {
  const d = await get(`/${season}/constructorStandings.json`);
  const list = d.StandingsTable.StandingsLists[0]?.ConstructorStandings || [];
  return list.map((s) => ({
    id: s.Constructor.constructorId,
    pos: +s.position,
    name: s.Constructor.name,
    flag: NAT_FLAG[s.Constructor.nationality] || "🏁",
    pts: +s.points,
    wins: +s.wins,
    color: colorOf(s.Constructor.constructorId),
  }));
}

// ── Résultats (course + sprint) ──
const mapResult = (race, type) => {
  const list = (type === "sprint" ? race.SprintResults : race.Results) || [];
  const fl = list.find((x) => x.FastestLap?.rank === "1");
  return {
    round: +race.round,
    type,
    name: gpName(race) + (type === "sprint" ? " — Sprint" : ""),
    flag: COUNTRY_FLAG[race.Circuit.Location.country] || "🏁",
    date: new Date(race.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }),
    circuit: race.Circuit.circuitName,
    pole: list.find((x) => x.grid === "1")?.Driver.code || "—",
    fast: fl ? `${fl.Driver.code} · ${fl.FastestLap.Time.time}` : "—",
    top: list.slice(0, 10).map((x) => ({
      pos: +x.position,
      drv: x.Driver.code,
      name: `${x.Driver.givenName} ${x.Driver.familyName}`,
      team: x.Constructor.name,
      gap: x.position === "1" ? "Vainqueur" : x.Time?.time || x.status,
      pts: +x.points,
      color: colorOf(x.Constructor.constructorId),
      flag: NAT_FLAG[x.Driver.nationality] || "🏁",
    })),
    dnf: list.filter((x) => !/^(Finished|\+)/.test(x.status)).map((x) => `${x.Driver.code} (${x.status})`),
  };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Les résultats passés ne changent plus : on les garde en cache dans le navigateur
export async function fetchResults(cal, season) {
  const out = [];
  const finished = cal.filter(raceOver);
  for (const g of finished) {
    const types = g.hasSprint ? ["race", "sprint"] : ["race"];
    for (const type of types) {
      const key = `f1res-${season}-${g.round}-${type}`;
      let item = null;
      try { item = JSON.parse(localStorage.getItem(key)); } catch {}
      if (!item) {
        try {
          const d = await get(`/${season}/${g.round}/${type === "sprint" ? "sprint" : "results"}.json`);
          const race = d.RaceTable.Races[0];
          if (race) {
            item = mapResult(race, type);
            try { localStorage.setItem(key, JSON.stringify(item)); } catch {}
          }
        } catch (e) { console.warn("Résultat manquant", g.round, type, e); }
        await sleep(300); // on évite la limite de requêtes de l'API
      }
      if (item) out.push({ ...item, season });
    }
  }
  // plus récent d'abord, course avant sprint
  return out.sort((a, b) => b.round - a.round || (a.type === "race" ? -1 : 1));
}