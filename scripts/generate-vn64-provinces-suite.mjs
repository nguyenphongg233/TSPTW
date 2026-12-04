import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(REPO_ROOT, "data/geo/provinces");
const OSRM_BASE_URL = (process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org").replace(/\/+$/, "");

const SHIFT_START_0800 = 8 * 3600;
const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const CONCURRENCY = 4;

const PROVINCES = [
  { id: 1, slug: "vn_01_ha_noi", name: "Hà Nội", x: 105.8542, y: 21.0285 },
  { id: 2, slug: "vn_02_ha_tay_son_tay", name: "Hà Tây (Sơn Tây)", x: 105.505, y: 21.139 },
  { id: 3, slug: "vn_03_vinh_phuc", name: "Vĩnh Phúc", x: 105.5967, y: 21.3089 },
  { id: 4, slug: "vn_04_phu_tho", name: "Phú Thọ", x: 105.4019, y: 21.3227 },
  { id: 5, slug: "vn_05_tuyen_quang", name: "Tuyên Quang", x: 105.2142, y: 21.8236 },
  { id: 6, slug: "vn_06_ha_giang", name: "Hà Giang", x: 104.9836, y: 22.8233 },
  { id: 7, slug: "vn_07_yen_bai", name: "Yên Bái", x: 104.8986, y: 21.7051 },
  { id: 8, slug: "vn_08_lao_cai", name: "Lào Cai", x: 103.9707, y: 22.4856 },
  { id: 9, slug: "vn_09_lai_chau", name: "Lai Châu", x: 103.4703, y: 22.3862 },
  { id: 10, slug: "vn_10_dien_bien", name: "Điện Biên", x: 103.0169, y: 21.386 },
  { id: 11, slug: "vn_11_son_la", name: "Sơn La", x: 103.9188, y: 21.3256 },
  { id: 12, slug: "vn_12_hoa_binh", name: "Hòa Bình", x: 105.3376, y: 20.8172 },
  { id: 13, slug: "vn_13_thai_nguyen", name: "Thái Nguyên", x: 105.8482, y: 21.5942 },
  { id: 14, slug: "vn_14_bac_kan", name: "Bắc Kạn", x: 105.8348, y: 22.147 },
  { id: 15, slug: "vn_15_cao_bang", name: "Cao Bằng", x: 106.2579, y: 22.6657 },
  { id: 16, slug: "vn_16_lang_son", name: "Lạng Sơn", x: 106.7615, y: 21.8537 },
  { id: 17, slug: "vn_17_bac_giang", name: "Bắc Giang", x: 106.1975, y: 21.2731 },
  { id: 18, slug: "vn_18_bac_ninh", name: "Bắc Ninh", x: 106.0763, y: 21.1861 },
  { id: 19, slug: "vn_19_quang_ninh", name: "Quảng Ninh", x: 107.0734, y: 20.9505 },
  { id: 20, slug: "vn_20_hai_phong", name: "Hải Phòng", x: 106.6881, y: 20.8449 },
  { id: 21, slug: "vn_21_hai_duong", name: "Hải Dương", x: 106.3309, y: 20.9373 },
  { id: 22, slug: "vn_22_hung_yen", name: "Hưng Yên", x: 106.0511, y: 20.6464 },
  { id: 23, slug: "vn_23_thai_binh", name: "Thái Bình", x: 106.3422, y: 20.4463 },
  { id: 24, slug: "vn_24_ha_nam", name: "Hà Nam", x: 105.913, y: 20.5411 },
  { id: 25, slug: "vn_25_nam_dinh", name: "Nam Định", x: 106.1621, y: 20.4388 },
  { id: 26, slug: "vn_26_ninh_binh", name: "Ninh Bình", x: 105.9745, y: 20.2506 },
  { id: 27, slug: "vn_27_thanh_hoa", name: "Thanh Hóa", x: 105.7852, y: 19.8067 },
  { id: 28, slug: "vn_28_nghe_an", name: "Nghệ An", x: 105.6813, y: 18.6796 },
  { id: 29, slug: "vn_29_ha_tinh", name: "Hà Tĩnh", x: 105.9057, y: 18.3428 },
  { id: 30, slug: "vn_30_quang_binh", name: "Quảng Bình", x: 106.6223, y: 17.4676 },
  { id: 31, slug: "vn_31_quang_tri", name: "Quảng Trị", x: 107.1003, y: 16.8163 },
  { id: 32, slug: "vn_32_thua_thien_hue", name: "Thừa Thiên Huế", x: 107.5909, y: 16.4637 },
  { id: 33, slug: "vn_33_da_nang", name: "Đà Nẵng", x: 108.2022, y: 16.0544 },
  { id: 34, slug: "vn_34_quang_nam", name: "Quảng Nam", x: 108.474, y: 15.5736 },
  { id: 35, slug: "vn_35_quang_ngai", name: "Quảng Ngãi", x: 108.8044, y: 15.1214 },
  { id: 36, slug: "vn_36_binh_dinh", name: "Bình Định", x: 109.2197, y: 13.783 },
  { id: 37, slug: "vn_37_phu_yen", name: "Phú Yên", x: 109.3086, y: 13.0955 },
  { id: 38, slug: "vn_38_khanh_hoa", name: "Khánh Hòa", x: 109.1967, y: 12.2388 },
  { id: 39, slug: "vn_39_ninh_thuan", name: "Ninh Thuận", x: 108.992, y: 11.5679 },
  { id: 40, slug: "vn_40_binh_thuan", name: "Bình Thuận", x: 108.1021, y: 10.9289 },
  { id: 41, slug: "vn_41_kon_tum", name: "Kon Tum", x: 108.0005, y: 14.3498 },
  { id: 42, slug: "vn_42_gia_lai", name: "Gia Lai", x: 108.0005, y: 13.9833 },
  { id: 43, slug: "vn_43_dak_lak", name: "Đắk Lắk", x: 108.0378, y: 12.6662 },
  { id: 44, slug: "vn_44_dak_nong", name: "Đắk Nông", x: 107.6909, y: 11.9982 },
  { id: 45, slug: "vn_45_lam_dong", name: "Lâm Đồng", x: 108.4583, y: 11.9404 },
  { id: 46, slug: "vn_46_binh_phuoc", name: "Bình Phước", x: 106.8902, y: 11.535 },
  { id: 47, slug: "vn_47_tay_ninh", name: "Tây Ninh", x: 106.0983, y: 11.3352 },
  { id: 48, slug: "vn_48_binh_duong", name: "Bình Dương", x: 106.6519, y: 10.9805 },
  { id: 49, slug: "vn_49_dong_nai", name: "Đồng Nai", x: 106.8427, y: 10.9574 },
  { id: 50, slug: "vn_50_ba_ria_vung_tau", name: "Bà Rịa – Vũng Tàu", x: 107.168, y: 10.502 },
  { id: 51, slug: "vn_51_tp_hcm", name: "TP. Hồ Chí Minh", x: 106.7009, y: 10.7769 },
  { id: 52, slug: "vn_52_long_an", name: "Long An", x: 106.4137, y: 10.5359 },
  { id: 53, slug: "vn_53_tien_giang", name: "Tiền Giang", x: 106.35, y: 10.36 },
  { id: 54, slug: "vn_54_ben_tre", name: "Bến Tre", x: 106.3755, y: 10.2434 },
  { id: 55, slug: "vn_55_tra_vinh", name: "Trà Vinh", x: 106.3452, y: 9.9347 },
  { id: 56, slug: "vn_56_vinh_long", name: "Vĩnh Long", x: 105.9722, y: 10.2537 },
  { id: 57, slug: "vn_57_dong_thap", name: "Đồng Tháp", x: 105.6331, y: 10.4592 },
  { id: 58, slug: "vn_58_an_giang", name: "An Giang", x: 105.4352, y: 10.3864 },
  { id: 59, slug: "vn_59_kien_giang", name: "Kiên Giang", x: 105.0809, y: 10.0125 },
  { id: 60, slug: "vn_60_can_tho", name: "Cần Thơ", x: 105.7851, y: 10.0452 },
  { id: 61, slug: "vn_61_hau_giang", name: "Hậu Giang", x: 105.4671, y: 9.7845 },
  { id: 62, slug: "vn_62_soc_trang", name: "Sóc Trăng", x: 105.9739, y: 9.6025 },
  { id: 63, slug: "vn_63_bac_lieu", name: "Bạc Liêu", x: 105.7244, y: 9.294 },
  { id: 64, slug: "vn_64_ca_mau", name: "Cà Mau", x: 105.1524, y: 9.1769 },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function haversineDistanceMeters(lng1, lat1, lng2, lat2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const lat1Rad = lat1 * DEG_TO_RAD;
  const lat2Rad = lat2 * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

function computeHaversineMatrix(coords, speedKmh, circuity) {
  const m = coords.length;
  const metersPerSec = Math.max(0.5, (speedKmh * 1000) / 3600);
  const matrix = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let i = 0; i < m; i++) {
    const a = coords[i];
    for (let j = i + 1; j < m; j++) {
      const b = coords[j];
      const roadMeters = haversineDistanceMeters(a.x, a.y, b.x, b.y) * circuity;
      const sec = Math.max(1, Math.round(roadMeters / metersPerSec));
      matrix[i][j] = sec;
      matrix[j][i] = sec;
    }
  }
  return matrix;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchOsrmTable(coords) {
  const coordPath = coords.map((pt) => `${pt.x.toFixed(6)},${pt.y.toFixed(6)}`).join(";");
  const url = `${OSRM_BASE_URL}/table/v1/driving/${coordPath}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.code !== "Ok" || !Array.isArray(data.durations) || !Array.isArray(data.sources)) {
        throw new Error(`OSRM error: ${data.code ?? "invalid"}`);
      }
      return data;
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(500 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Exhausted OSRM retries");
}

function directionLabel(centerX, centerY, x, y, index, provinceName) {
  const dx = x - centerX;
  const dy = y - centerY;
  const ns = dy >= 0 ? "Bắc" : "Nam";
  const ew = dx >= 0 ? "Đông" : "Tây";
  const ratio = Math.abs(dy) / Math.max(1e-9, Math.abs(dx));
  let sector = `${ns} ${ew}`;
  if (ratio > 2.2) sector = ns;
  else if (ratio < 0.45) sector = ew;
  return `Điểm #${index} (${sector} ${provinceName})`;
}

function generateRingCandidates(prov, rng, count, minKm, maxKm) {
  const latRad = prov.y * DEG_TO_RAD;
  const kmPerDegLng = 111.32 * Math.cos(latRad);
  const kmPerDegLat = 110.574;
  const out = [];
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2;
    const angle = baseAngle + (rng() - 0.5) * 0.25;
    const r = minKm + Math.sqrt(rng()) * (maxKm - minKm);
    const x = Number((prov.x + (r * Math.cos(angle)) / kmPerDegLng).toFixed(5));
    const y = Number((prov.y + (r * Math.sin(angle)) / kmPerDegLat).toFixed(5));
    out.push({ x, y });
  }
  return out;
}

function buildGoodClosedTour(matrix) {
  const m = matrix.length;
  const visited = new Array(m).fill(false);
  visited[0] = true;
  const tour = [];
  let cur = 0;
  for (let step = 1; step < m; step++) {
    let bestNext = -1;
    let bestCost = Infinity;
    for (let cand = 1; cand < m; cand++) {
      if (!visited[cand] && matrix[cur][cand] < bestCost) {
        bestCost = matrix[cur][cand];
        bestNext = cand;
      }
    }
    visited[bestNext] = true;
    tour.push(bestNext);
    cur = bestNext;
  }

  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < tour.length - 1; i++) {
      for (let j = i + 1; j < tour.length; j++) {
        const a = i === 0 ? 0 : tour[i - 1];
        const b = tour[i];
        const c = tour[j];
        const d = j === tour.length - 1 ? 0 : tour[j + 1];
        const before = matrix[a][b] + matrix[c][d];
        const after = matrix[a][c] + matrix[b][d];
        if (after < before) {
          let l = i;
          let r = j;
          while (l < r) {
            [tour[l], tour[r]] = [tour[r], tour[l]];
            l++;
            r--;
          }
          improved = true;
        }
      }
    }
  }
  return tour;
}

function simulateArrivalTimes(tour, matrix, serviceTimes) {
  const arrivals = new Array(matrix.length).fill(0);
  let t = 0;
  let prev = 0;
  for (const id of tour) {
    t += matrix[prev][id];
    arrivals[id] = t;
    t += serviceTimes[id];
    prev = id;
  }
  return { arrivals, returnTime: t + matrix[prev][0] };
}

function verifyTourFeasible(tour, matrix, nodesById) {
  let t = 0;
  let prev = 0;
  for (const id of tour) {
    const node = nodesById.get(id);
    const arr = t + matrix[prev][id];
    const start = Math.max(arr, node.e);
    const finish = start + node.s;
    if (finish > node.l) {
      throw new Error(`Infeasible stop #${id}: finish=${finish} > l=${node.l}`);
    }
    t = finish;
    prev = id;
  }
  const depot = nodesById.get(0);
  const ret = t + matrix[prev][0];
  if (ret > depot.l) {
    throw new Error(`Depot return infeasible: ret=${ret} > l=${depot.l}`);
  }
  return ret;
}

async function generateProvince(prov) {
  const rng = mulberry32(prov.id * 977 + 20261204);
  let depot = { x: prov.x, y: prov.y };
  const selected = [];

  const rings = [
    { count: 36, minKm: 0.8, maxKm: 6.5 },
    { count: 36, minKm: 0.4, maxKm: 4.2 },
    { count: 36, minKm: 0.25, maxKm: 2.8 },
  ];

  for (const ring of rings) {
    if (selected.length >= 20) break;
    const candidates = generateRingCandidates(prov, rng, ring.count, ring.minKm, ring.maxKm);
    const queryCoords = [{ x: prov.x, y: prov.y }, ...candidates];
    const table = await fetchOsrmTable(queryCoords);

    const snappedDepotLoc = table.sources[0]?.location;
    if (Array.isArray(snappedDepotLoc) && selected.length === 0) {
      depot = {
        x: Number(snappedDepotLoc[0].toFixed(5)),
        y: Number(snappedDepotLoc[1].toFixed(5)),
      };
    }

    for (let i = 1; i < queryCoords.length && selected.length < 20; i++) {
      const src = table.sources[i];
      if (!src || !Array.isArray(src.location) || (src.distance ?? 9999) > 2000) continue;
      const toDur = table.durations[0]?.[i];
      const backDur = table.durations[i]?.[0];
      if (typeof toDur !== "number" || typeof backDur !== "number") continue;

      const sx = Number(src.location[0].toFixed(5));
      const sy = Number(src.location[1].toFixed(5));
      if (haversineDistanceMeters(depot.x, depot.y, sx, sy) < 250) continue;
      const tooClose = selected.some((p) => haversineDistanceMeters(p.x, p.y, sx, sy) < 250);
      if (tooClose) continue;

      const roadName = typeof src.name === "string" ? src.name.trim() : "";
      selected.push({
        x: sx,
        y: sy,
        roadName,
      });
    }
  }

  if (selected.length < 20) {
    throw new Error(`${prov.slug}: only found ${selected.length}/20 road-snapped stops`);
  }

  const finalCoords = [depot, ...selected.slice(0, 20).map((s) => ({ x: s.x, y: s.y }))];
  const speedKmh = 30;
  const euclidMatrix = computeHaversineMatrix(finalCoords, speedKmh, 1.0);
  const fallbackMatrix = computeHaversineMatrix(finalCoords, speedKmh, 1.35);

  const osrmTable = await fetchOsrmTable(finalCoords);
  const osrmMatrix = Array.from({ length: 21 }, () => new Array(21).fill(0));
  let repairedCells = 0;
  for (let i = 0; i < 21; i++) {
    for (let j = 0; j < 21; j++) {
      if (i === j) continue;
      const d = osrmTable.durations[i]?.[j];
      if (typeof d === "number" && Number.isFinite(d) && d >= 0) {
        osrmMatrix[i][j] = Math.max(1, Math.round(d));
      } else {
        osrmMatrix[i][j] = fallbackMatrix[i][j];
        repairedCells += 1;
      }
    }
  }

  const serviceOptions = [300, 300, 360, 420, 480];
  const serviceTimes = [0];
  for (let id = 1; id <= 20; id++) {
    serviceTimes.push(serviceOptions[Math.floor(rng() * serviceOptions.length)]);
  }

  const tour = buildGoodClosedTour(osrmMatrix);
  const simOsrm = simulateArrivalTimes(tour, osrmMatrix, serviceTimes);
  const simEuclid = simulateArrivalTimes(tour, euclidMatrix, serviceTimes);

  const snapSec = 300;
  const padBeforeSec = 1800;
  const padAfterSec = 5400;
  const depotL =
    Math.ceil((Math.max(simOsrm.returnTime, simEuclid.returnTime) * 1.15) / snapSec) * snapSec;

  const nodes = [
    {
      id: 0,
      name: `Kho Trung Tâm ${prov.name}`,
      e: 0,
      l: depotL,
      s: 0,
      x: finalCoords[0].x,
      y: finalCoords[0].y,
    },
  ];

  for (let id = 1; id <= 20; id++) {
    const s = serviceTimes[id];
    const minArr = Math.min(simOsrm.arrivals[id], simEuclid.arrivals[id]);
    const maxFinish = Math.max(simOsrm.arrivals[id], simEuclid.arrivals[id]) + s;
    const e = Math.floor(Math.max(0, minArr - padBeforeSec) / snapSec) * snapSec;
    const l = Math.ceil((maxFinish + padAfterSec) / snapSec) * snapSec;
    const stopItem = selected[id - 1];
    const label =
      stopItem.roadName.length > 0
        ? `${stopItem.roadName} – ${prov.name}`
        : directionLabel(depot.x, depot.y, stopItem.x, stopItem.y, id, prov.name);
    nodes.push({ id, name: label, e, l, s, x: stopItem.x, y: stopItem.y });
  }

  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const retOsrm = verifyTourFeasible(tour, osrmMatrix, nodesById);
  const retEuclid = verifyTourFeasible(tour, euclidMatrix, nodesById);

  const preset = {
    name: prov.slug,
    title: `${prov.name} Delivery (20 stops)`,
    city: prov.name,
    description: `Road-snapped urban logistics testcase in ${prov.name} (20 delivery stops + central depot, feasible under both Euclid Debug & Real Road).`,
    n: 20,
    routeMode: "closed",
    startTimeSec: SHIFT_START_0800,
    center: [finalCoords[0].x, finalCoords[0].y],
    zoom: 12.2,
    defaultSpeedKmh: speedKmh,
    defaultCircuity: 1.0,
    nodes,
  };

  fs.writeFileSync(path.join(OUT_DIR, `${prov.slug}.json`), `${JSON.stringify(preset, null, 2)}\n`, "utf8");
  return {
    id: prov.id,
    name: prov.slug,
    city: prov.name,
    n: 20,
    osrmHours: Number((retOsrm / 3600).toFixed(2)),
    euclidHours: Number((retEuclid / 3600).toFixed(2)),
    repairedCells,
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const summaries = new Array(PROVINCES.length);
  let cursor = 0;

  async function worker() {
    while (cursor < PROVINCES.length) {
      const idx = cursor++;
      const prov = PROVINCES[idx];
      const info = await generateProvince(prov);
      summaries[idx] = info;
      console.log(
        `[${String(info.id).padStart(2, "0")}/64] ${info.name} (${info.city}): OSRM=${info.osrmHours}h, Euclid=${info.euclidHours}h, repaired=${info.repairedCells}`,
      );
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  fs.writeFileSync(path.join(OUT_DIR, "index.json"), `${JSON.stringify(summaries, null, 2)}\n`, "utf8");
  console.log(`\nGenerated ${summaries.length}/64 verified provincial testcases in ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
