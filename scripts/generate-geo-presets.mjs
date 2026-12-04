import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(REPO_ROOT, "apps/api/src/services/geo-presets.ts");
const OSRM_BASE_URL = (process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org").replace(/\/+$/, "");

const SHIFT_START_0800 = 8 * 3600;
const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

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

async function fetchOsrmBlock(coords, srcIndices, dstIndices) {
  const coordPath = coords.map((pt) => `${pt.x.toFixed(6)},${pt.y.toFixed(6)}`).join(";");
  const params = [];
  if (srcIndices && dstIndices) {
    params.push(`sources=${srcIndices.join(";")}`);
    params.push(`destinations=${dstIndices.join(";")}`);
  }
  const url = `${OSRM_BASE_URL}/table/v1/driving/${coordPath}${params.length ? `?${params.join("&")}` : ""}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.code !== "Ok" || !Array.isArray(data.durations)) {
      throw new Error(`OSRM error: ${data.code ?? "invalid"}`);
    }
    return data.durations;
  } finally {
    clearTimeout(timer);
  }
}

async function computeOsrmMatrix(coords, speedKmh) {
  const m = coords.length;
  const fallback = computeHaversineMatrix(coords, speedKmh, 1.35);
  const matrix = Array.from({ length: m }, () => new Array(m).fill(0));
  let repaired = 0;

  try {
    if (m <= 50) {
      const durations = await fetchOsrmBlock(coords);
      for (let i = 0; i < m; i++) {
        for (let j = 0; j < m; j++) {
          if (i === j) continue;
          const d = durations[i]?.[j];
          if (typeof d === "number" && Number.isFinite(d) && d >= 0) {
            matrix[i][j] = Math.max(1, Math.round(d));
          } else {
            matrix[i][j] = fallback[i][j];
            repaired++;
          }
        }
      }
      return { matrix, provider: "osrm", repaired };
    }

    const CHUNK = 25;
    for (let si = 0; si < m; si += CHUNK) {
      const src = [];
      for (let k = si; k < Math.min(m, si + CHUNK); k++) src.push(k);
      for (let di = 0; di < m; di += CHUNK) {
        const dst = [];
        for (let k = di; k < Math.min(m, di + CHUNK); k++) dst.push(k);
        const block = await fetchOsrmBlock(coords, src, dst);
        for (let r = 0; r < src.length; r++) {
          const i = src[r];
          for (let c = 0; c < dst.length; c++) {
            const j = dst[c];
            if (i === j) continue;
            const d = block[r]?.[c];
            if (typeof d === "number" && Number.isFinite(d) && d >= 0) {
              matrix[i][j] = Math.max(1, Math.round(d));
            } else {
              matrix[i][j] = fallback[i][j];
              repaired++;
            }
          }
        }
      }
    }
    return { matrix, provider: "osrm_chunked", repaired };
  } catch (err) {
    return {
      matrix: fallback,
      provider: `haversine_fallback (${err instanceof Error ? err.message : String(err)})`,
      repaired: m * (m - 1),
    };
  }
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
  const returnTime = t + matrix[prev][0];
  return { arrivals, returnTime };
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
      throw new Error(`Infeasible stop #${id} (${node.name}): finish=${finish} > l=${node.l}`);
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

const PRESET_SPECS = [
  {
    name: "hanoi_inner_25",
    title: "Hà Nội Inner-City Delivery (25 stops)",
    city: "Hà Nội",
    description:
      "Depot at Hoàn Kiếm servicing 25 urban drops across Ba Đình, Đống Đa, Cầu Giấy, Tây Hồ, Thanh Xuân, and Hoàng Mai (feasible under both Euclid Debug & Real Road).",
    routeMode: "closed",
    startTimeSec: SHIFT_START_0800,
    center: [105.8342, 21.0278],
    zoom: 12.2,
    defaultSpeedKmh: 30,
    defaultCircuity: 1.0,
    padBeforeSec: 2400,
    padAfterSec: 7200,
    snapSec: 300,
    rawNodes: [
      { id: 0, name: "Kho Trung Tâm Hoàn Kiếm", s: 0, x: 105.8542, y: 21.0285 },
      { id: 1, name: "Tràng Tiền Plaza", s: 300, x: 105.8533, y: 21.0245 },
      { id: 2, name: "Nhà Thờ Lớn", s: 300, x: 105.849, y: 21.0288 },
      { id: 3, name: "Phố Huế – Vincom Bà Triệu", s: 360, x: 105.8515, y: 21.0117 },
      { id: 4, name: "Lò Đúc – Hai Bà Trưng", s: 300, x: 105.8588, y: 21.0148 },
      { id: 5, name: "Phan Đình Phùng – Ba Đình", s: 300, x: 105.8408, y: 21.0402 },
      { id: 6, name: "Hoàng Hoa Thám – Ngọc Hà", s: 360, x: 105.8265, y: 21.0418 },
      { id: 7, name: "Kim Mã – Liễu Giai", s: 420, x: 105.8148, y: 21.0319 },
      { id: 8, name: "Đào Tấn – Thủ Lệ", s: 300, x: 105.8068, y: 21.0315 },
      { id: 9, name: "Tô Ngọc Vân – Tây Hồ", s: 360, x: 105.8245, y: 21.0668 },
      { id: 10, name: "Lạc Long Quân – Bưởi", s: 300, x: 105.8085, y: 21.0575 },
      { id: 11, name: "Hoàng Quốc Việt", s: 360, x: 105.792, y: 21.0462 },
      { id: 12, name: "Xuân Thủy – Cầu Giấy", s: 420, x: 105.7835, y: 21.0368 },
      { id: 13, name: "Duy Tân – Khu VP Cầu Giấy", s: 480, x: 105.7825, y: 21.0308 },
      { id: 14, name: "Trung Hòa – Trần Duy Hưng", s: 360, x: 105.8018, y: 21.0085 },
      { id: 15, name: "Láng Hạ – Thành Công", s: 300, x: 105.8152, y: 21.0158 },
      { id: 16, name: "Thái Hà – Chùa Bộc", s: 360, x: 105.8242, y: 21.0092 },
      { id: 17, name: "Xã Đàn – Ô Chợ Dừa", s: 300, x: 105.8308, y: 21.0175 },
      { id: 18, name: "Nguyễn Trãi – Ngã Tư Sở", s: 420, x: 105.8195, y: 21.0028 },
      { id: 19, name: "Lê Văn Lương – Nhân Chính", s: 300, x: 105.8055, y: 21.0038 },
      { id: 20, name: "Vũ Trọng Phụng – Thanh Xuân", s: 360, x: 105.8082, y: 20.9968 },
      { id: 21, name: "Linh Đàm – Giải Phóng", s: 420, x: 105.8398, y: 20.9685 },
      { id: 22, name: "Tân Mai – Trương Định", s: 300, x: 105.8482, y: 20.9852 },
      { id: 23, name: "Times City – Minh Khai", s: 480, x: 105.8682, y: 20.9958 },
      { id: 24, name: "Bạch Mai – Thanh Nhàn", s: 300, x: 105.8522, y: 21.0032 },
      { id: 25, name: "Trần Khát Chân – Lò Đúc", s: 300, x: 105.8582, y: 21.0085 },
    ],
  },
  {
    name: "hcmc_central_25",
    title: "TP.HCM Central Delivery (25 stops)",
    city: "TP. Hồ Chí Minh",
    description:
      "Depot near Bến Thành (Q1) covering 25 drops across Q1, Q3, Q4, Q5, Q7, Q10, Bình Thạnh, Phú Nhuận, Tân Bình, and Thảo Điền (feasible under both Euclid Debug & Real Road).",
    routeMode: "closed",
    startTimeSec: SHIFT_START_0800,
    center: [106.695, 10.7769],
    zoom: 12.1,
    defaultSpeedKmh: 30,
    defaultCircuity: 1.0,
    padBeforeSec: 2400,
    padAfterSec: 7200,
    snapSec: 300,
    rawNodes: [
      { id: 0, name: "Kho Trung Tâm Quận 1", s: 0, x: 106.7009, y: 10.7769 },
      { id: 1, name: "Chợ Bến Thành", s: 300, x: 106.698, y: 10.7725 },
      { id: 2, name: "Nhà Thờ Đức Bà – Q1", s: 300, x: 106.699, y: 10.7798 },
      { id: 3, name: "Nguyễn Thị Minh Khai – Đa Kao", s: 360, x: 106.7025, y: 10.7882 },
      { id: 4, name: "Võ Văn Tần – Quận 3", s: 300, x: 106.6895, y: 10.7762 },
      { id: 5, name: "Hai Bà Trưng – Tân Định", s: 360, x: 106.6908, y: 10.7905 },
      { id: 6, name: "Phan Xích Long – Phú Nhuận", s: 420, x: 106.6885, y: 10.7995 },
      { id: 7, name: "Nguyễn Văn Trỗi – Phú Nhuận", s: 300, x: 106.6752, y: 10.7958 },
      { id: 8, name: "Cộng Hòa – Tân Bình", s: 420, x: 106.6528, y: 10.8015 },
      { id: 9, name: "Hoàng Văn Thụ – Sân Bay", s: 360, x: 106.6645, y: 10.8002 },
      { id: 10, name: "Lê Văn Sỹ – Tân Bình", s: 300, x: 106.6708, y: 10.7908 },
      { id: 11, name: "Sư Vạn Hạnh – Quận 10", s: 420, x: 106.6685, y: 10.7712 },
      { id: 12, name: "3 Tháng 2 – Ngã Bảy", s: 300, x: 106.6748, y: 10.7662 },
      { id: 13, name: "An Dương Vương – Quận 5", s: 360, x: 106.6778, y: 10.7582 },
      { id: 14, name: "Chợ Lớn – Nguyễn Trãi Q5", s: 420, x: 106.6602, y: 10.7535 },
      { id: 15, name: "Võ Văn Kiệt – Bến Chương Dương", s: 300, x: 106.6922, y: 10.7628 },
      { id: 16, name: "Bến Vân Đồn – Quận 4", s: 360, x: 106.7015, y: 10.7642 },
      { id: 17, name: "Nguyễn Hữu Thọ – Him Lam Q7", s: 420, x: 106.7012, y: 10.7422 },
      { id: 18, name: "Nguyễn Văn Linh – Phú Mỹ Hưng", s: 480, x: 106.7178, y: 10.7295 },
      { id: 19, name: "Huỳnh Tấn Phát – Quận 7", s: 300, x: 106.7275, y: 10.7458 },
      { id: 20, name: "Thủ Thiêm – Mai Chí Thọ", s: 360, x: 106.7245, y: 10.7765 },
      { id: 21, name: "Thảo Điền – Xuân Thủy", s: 420, x: 106.7335, y: 10.8035 },
      { id: 22, name: "Vinhomes Central Park", s: 360, x: 106.7218, y: 10.7948 },
      { id: 23, name: "Hàng Xanh – Điện Biên Phủ", s: 300, x: 106.7115, y: 10.8012 },
      { id: 24, name: "Bạch Đằng – Bình Thạnh", s: 300, x: 106.7038, y: 10.8022 },
      { id: 25, name: "Nguyễn Hữu Cảnh – Ba Son", s: 300, x: 106.7082, y: 10.7852 },
    ],
  },
  {
    name: "vietnam_64_provinces",
    title: "Việt Nam 64 Tỉnh Thành (National Logistics)",
    city: "Việt Nam (64 Tỉnh Thành)",
    description:
      "National mainland logistics tour covering all 63 provinces/cities + historic Hà Tây (Sơn Tây) from Depot Hà Nội, with time windows verified feasible for both Euclid Debug (50 km/h) and OSRM Real Road.",
    routeMode: "closed",
    startTimeSec: SHIFT_START_0800,
    center: [106.2, 16.0],
    zoom: 5.4,
    defaultSpeedKmh: 50,
    defaultCircuity: 1.0,
    padBeforeSec: 7200,
    padAfterSec: 21600,
    snapSec: 900,
    rawNodes: [
      { id: 0, name: "Kho Điều Phối Quốc Gia (Hà Nội)", s: 0, x: 105.8902, y: 21.0455 },
      { id: 1, name: "Hà Nội (Hoàn Kiếm)", s: 1200, x: 105.8542, y: 21.0285 },
      { id: 2, name: "Hà Tây – Sơn Tây", s: 1200, x: 105.505, y: 21.139 },
      { id: 3, name: "Vĩnh Phúc (Vĩnh Yên)", s: 1200, x: 105.5967, y: 21.3089 },
      { id: 4, name: "Phú Thọ (Việt Trì)", s: 1200, x: 105.4019, y: 21.3227 },
      { id: 5, name: "Tuyên Quang", s: 1200, x: 105.2142, y: 21.8236 },
      { id: 6, name: "Hà Giang", s: 1200, x: 104.9836, y: 22.8233 },
      { id: 7, name: "Yên Bái", s: 1200, x: 104.8986, y: 21.7051 },
      { id: 8, name: "Lào Cai", s: 1500, x: 103.9707, y: 22.4856 },
      { id: 9, name: "Lai Châu", s: 1200, x: 103.4703, y: 22.3862 },
      { id: 10, name: "Điện Biên (Điện Biên Phủ)", s: 1500, x: 103.0169, y: 21.386 },
      { id: 11, name: "Sơn La", s: 1200, x: 103.9188, y: 21.3256 },
      { id: 12, name: "Hòa Bình", s: 1200, x: 105.3376, y: 20.8172 },
      { id: 13, name: "Thái Nguyên", s: 1200, x: 105.8482, y: 21.5942 },
      { id: 14, name: "Bắc Kạn", s: 1200, x: 105.8348, y: 22.147 },
      { id: 15, name: "Cao Bằng", s: 1200, x: 106.2579, y: 22.6657 },
      { id: 16, name: "Lạng Sơn", s: 1500, x: 106.7615, y: 21.8537 },
      { id: 17, name: "Bắc Giang", s: 1200, x: 106.1975, y: 21.2731 },
      { id: 18, name: "Bắc Ninh", s: 1200, x: 106.0763, y: 21.1861 },
      { id: 19, name: "Quảng Ninh (Hạ Long)", s: 1500, x: 107.0734, y: 20.9505 },
      { id: 20, name: "Hải Phòng", s: 1800, x: 106.6881, y: 20.8449 },
      { id: 21, name: "Hải Dương", s: 1200, x: 106.3309, y: 20.9373 },
      { id: 22, name: "Hưng Yên", s: 1200, x: 106.0511, y: 20.6464 },
      { id: 23, name: "Thái Bình", s: 1200, x: 106.3422, y: 20.4463 },
      { id: 24, name: "Hà Nam (Phủ Lý)", s: 1200, x: 105.913, y: 20.5411 },
      { id: 25, name: "Nam Định", s: 1200, x: 106.1621, y: 20.4388 },
      { id: 26, name: "Ninh Bình", s: 1200, x: 105.9745, y: 20.2506 },
      { id: 27, name: "Thanh Hóa", s: 1500, x: 105.7852, y: 19.8067 },
      { id: 28, name: "Nghệ An (Vinh)", s: 1500, x: 105.6813, y: 18.6796 },
      { id: 29, name: "Hà Tĩnh", s: 1200, x: 105.9057, y: 18.3428 },
      { id: 30, name: "Quảng Bình (Đồng Hới)", s: 1200, x: 106.6223, y: 17.4676 },
      { id: 31, name: "Quảng Trị (Đông Hà)", s: 1200, x: 107.1003, y: 16.8163 },
      { id: 32, name: "Thừa Thiên Huế", s: 1500, x: 107.5909, y: 16.4637 },
      { id: 33, name: "Đà Nẵng", s: 1800, x: 108.2022, y: 16.0544 },
      { id: 34, name: "Quảng Nam (Tam Kỳ)", s: 1200, x: 108.474, y: 15.5736 },
      { id: 35, name: "Quảng Ngãi", s: 1200, x: 108.8044, y: 15.1214 },
      { id: 36, name: "Bình Định (Quy Nhơn)", s: 1500, x: 109.2197, y: 13.783 },
      { id: 37, name: "Phú Yên (Tuy Hòa)", s: 1200, x: 109.3086, y: 13.0955 },
      { id: 38, name: "Khánh Hòa (Nha Trang)", s: 1500, x: 109.1967, y: 12.2388 },
      { id: 39, name: "Ninh Thuận (Phan Rang)", s: 1200, x: 108.992, y: 11.5679 },
      { id: 40, name: "Bình Thuận (Phan Thiết)", s: 1500, x: 108.1021, y: 10.9289 },
      { id: 41, name: "Kon Tum", s: 1200, x: 108.0005, y: 14.3498 },
      { id: 42, name: "Gia Lai (Pleiku)", s: 1500, x: 108.0005, y: 13.9833 },
      { id: 43, name: "Đắk Lắk (Buôn Ma Thuột)", s: 1500, x: 108.0378, y: 12.6662 },
      { id: 44, name: "Đắk Nông (Gia Nghĩa)", s: 1200, x: 107.6909, y: 11.9982 },
      { id: 45, name: "Lâm Đồng (Đà Lạt)", s: 1500, x: 108.4583, y: 11.9404 },
      { id: 46, name: "Bình Phước (Đồng Xoài)", s: 1200, x: 106.8902, y: 11.535 },
      { id: 47, name: "Tây Ninh", s: 1200, x: 106.0983, y: 11.3352 },
      { id: 48, name: "Bình Dương (Thủ Dầu Một)", s: 1500, x: 106.6519, y: 10.9805 },
      { id: 49, name: "Đồng Nai (Biên Hòa)", s: 1500, x: 106.8427, y: 10.9574 },
      { id: 50, name: "Bà Rịa – Vũng Tàu", s: 1500, x: 107.168, y: 10.502 },
      { id: 51, name: "TP. Hồ Chí Minh", s: 1800, x: 106.7009, y: 10.7769 },
      { id: 52, name: "Long An (Tân An)", s: 1200, x: 106.4137, y: 10.5359 },
      { id: 53, name: "Tiền Giang (Mỹ Tho)", s: 1200, x: 106.35, y: 10.36 },
      { id: 54, name: "Bến Tre", s: 1200, x: 106.3755, y: 10.2434 },
      { id: 55, name: "Trà Vinh", s: 1200, x: 106.3452, y: 9.9347 },
      { id: 56, name: "Vĩnh Long", s: 1200, x: 105.9722, y: 10.2537 },
      { id: 57, name: "Đồng Tháp (Cao Lãnh)", s: 1200, x: 105.6331, y: 10.4592 },
      { id: 58, name: "An Giang (Long Xuyên)", s: 1500, x: 105.4352, y: 10.3864 },
      { id: 59, name: "Kiên Giang (Rạch Giá)", s: 1500, x: 105.0809, y: 10.0125 },
      { id: 60, name: "Cần Thơ", s: 1800, x: 105.7851, y: 10.0452 },
      { id: 61, name: "Hậu Giang (Vị Thanh)", s: 1200, x: 105.4671, y: 9.7845 },
      { id: 62, name: "Sóc Trăng", s: 1200, x: 105.9739, y: 9.6025 },
      { id: 63, name: "Bạc Liêu", s: 1200, x: 105.7244, y: 9.294 },
      { id: 64, name: "Cà Mau", s: 1500, x: 105.1524, y: 9.1769 },
    ],
  },
];

async function buildPreset(spec) {
  const coords = spec.rawNodes.map((n) => ({ x: n.x, y: n.y }));
  const serviceTimes = spec.rawNodes.map((n) => n.s);

  const euclidMatrix = computeHaversineMatrix(coords, spec.defaultSpeedKmh, spec.defaultCircuity);
  const { matrix: osrmMatrix, provider, repaired } = await computeOsrmMatrix(coords, spec.defaultSpeedKmh);

  const tour = buildGoodClosedTour(osrmMatrix);
  const simOsrm = simulateArrivalTimes(tour, osrmMatrix, serviceTimes);
  const simEuclid = simulateArrivalTimes(tour, euclidMatrix, serviceTimes);

  const depotL =
    Math.ceil(Math.max(simOsrm.returnTime, simEuclid.returnTime) * 1.15 / spec.snapSec) *
    spec.snapSec;

  const nodes = spec.rawNodes.map((n) => {
    if (n.id === 0) {
      return { id: 0, name: n.name, e: 0, l: depotL, s: 0, x: n.x, y: n.y };
    }
    const minArr = Math.min(simOsrm.arrivals[n.id], simEuclid.arrivals[n.id]);
    const maxFinish = Math.max(simOsrm.arrivals[n.id], simEuclid.arrivals[n.id]) + n.s;
    const rawE = Math.max(0, minArr - spec.padBeforeSec);
    const rawL = maxFinish + spec.padAfterSec;
    const e = Math.floor(rawE / spec.snapSec) * spec.snapSec;
    const l = Math.ceil(rawL / spec.snapSec) * spec.snapSec;
    return { id: n.id, name: n.name, e, l, s: n.s, x: n.x, y: n.y };
  });

  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const retOsrm = verifyTourFeasible(tour, osrmMatrix, nodesById);
  const retEuclid = verifyTourFeasible(tour, euclidMatrix, nodesById);

  console.log(
    `[OK] ${spec.name} (N=${nodes.length - 1}): provider=${provider}, repairedCells=${repaired}, refTour=[${tour.slice(0, 6).join(",")}...], OSRM=${(retOsrm / 3600).toFixed(2)}h, Euclid=${(retEuclid / 3600).toFixed(2)}h, depotL=${(depotL / 3600).toFixed(2)}h`,
  );

  return {
    name: spec.name,
    title: spec.title,
    city: spec.city,
    description: spec.description,
    n: nodes.length - 1,
    routeMode: spec.routeMode,
    startTimeSec: spec.startTimeSec,
    center: spec.center,
    zoom: spec.zoom,
    defaultSpeedKmh: spec.defaultSpeedKmh,
    defaultCircuity: spec.defaultCircuity,
    nodes,
  };
}

async function main() {
  const results = [];
  for (const spec of PRESET_SPECS) {
    results.push(await buildPreset(spec));
  }

  const fileContent = `import type { GeoPresetDetail, GeoPresetSummary } from "@tsptw/shared";

const SHIFT_START_0800 = 8 * 3600;

const GEO_PRESETS: GeoPresetDetail[] = ${JSON.stringify(results, null, 2).replace(
    /"startTimeSec": 28800/g,
    '"startTimeSec": SHIFT_START_0800',
  )};

export function listGeoPresets(): GeoPresetSummary[] {
  return GEO_PRESETS.map(({
    nodes: _nodes,
    defaultSpeedKmh: _speed,
    defaultCircuity: _circuity,
    ...summary
  }) => summary);
}

export function getGeoPreset(name: string): GeoPresetDetail | null {
  return GEO_PRESETS.find((preset) => preset.name === name) ?? null;
}
`;

  fs.writeFileSync(OUTPUT_PATH, fileContent, "utf8");
  console.log(`Wrote ${results.length} verified Geo presets to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
