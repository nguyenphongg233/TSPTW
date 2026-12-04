import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GeoPresetDetailSchema, type GeoPresetDetail, type GeoPresetSummary } from "@tsptw/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHIFT_START_0800 = 8 * 3600;

const FEATURED_GEO_PRESETS: GeoPresetDetail[] = [
  {
    "name": "hanoi_inner_25",
    "title": "Hà Nội Inner-City Delivery (25 stops)",
    "city": "Hà Nội",
    "description": "Depot at Hoàn Kiếm servicing 25 urban drops across Ba Đình, Đống Đa, Cầu Giấy, Tây Hồ, Thanh Xuân, and Hoàng Mai (feasible under both Euclid Debug & Real Road).",
    "n": 25,
    "routeMode": "closed",
    "startTimeSec": SHIFT_START_0800,
    "center": [
      105.8342,
      21.0278
    ],
    "zoom": 12.2,
    "defaultSpeedKmh": 30,
    "defaultCircuity": 1,
    "nodes": [
      {
        "id": 0,
        "name": "Kho Trung Tâm Hoàn Kiếm",
        "e": 0,
        "l": 17400,
        "s": 0,
        "x": 105.8542,
        "y": 21.0285
      },
      {
        "id": 1,
        "name": "Tràng Tiền Plaza",
        "e": 10500,
        "l": 22500,
        "s": 300,
        "x": 105.8533,
        "y": 21.0245
      },
      {
        "id": 2,
        "name": "Nhà Thờ Lớn",
        "e": 0,
        "l": 7800,
        "s": 300,
        "x": 105.849,
        "y": 21.0288
      },
      {
        "id": 3,
        "name": "Phố Huế – Vincom Bà Triệu",
        "e": 6600,
        "l": 18000,
        "s": 360,
        "x": 105.8515,
        "y": 21.0117
      },
      {
        "id": 4,
        "name": "Lò Đúc – Hai Bà Trưng",
        "e": 10200,
        "l": 21900,
        "s": 300,
        "x": 105.8588,
        "y": 21.0148
      },
      {
        "id": 5,
        "name": "Phan Đình Phùng – Ba Đình",
        "e": 0,
        "l": 8400,
        "s": 300,
        "x": 105.8408,
        "y": 21.0402
      },
      {
        "id": 6,
        "name": "Hoàng Hoa Thám – Ngọc Hà",
        "e": 0,
        "l": 9000,
        "s": 360,
        "x": 105.8265,
        "y": 21.0418
      },
      {
        "id": 7,
        "name": "Kim Mã – Liễu Giai",
        "e": 2400,
        "l": 13800,
        "s": 420,
        "x": 105.8148,
        "y": 21.0319
      },
      {
        "id": 8,
        "name": "Đào Tấn – Thủ Lệ",
        "e": 2100,
        "l": 12900,
        "s": 300,
        "x": 105.8068,
        "y": 21.0315
      },
      {
        "id": 9,
        "name": "Tô Ngọc Vân – Tây Hồ",
        "e": 0,
        "l": 9900,
        "s": 360,
        "x": 105.8245,
        "y": 21.0668
      },
      {
        "id": 10,
        "name": "Lạc Long Quân – Bưởi",
        "e": 0,
        "l": 10500,
        "s": 300,
        "x": 105.8085,
        "y": 21.0575
      },
      {
        "id": 11,
        "name": "Hoàng Quốc Việt",
        "e": 300,
        "l": 11100,
        "s": 360,
        "x": 105.792,
        "y": 21.0462
      },
      {
        "id": 12,
        "name": "Xuân Thủy – Cầu Giấy",
        "e": 900,
        "l": 11700,
        "s": 420,
        "x": 105.7835,
        "y": 21.0368
      },
      {
        "id": 13,
        "name": "Duy Tân – Khu VP Cầu Giấy",
        "e": 1200,
        "l": 12300,
        "s": 480,
        "x": 105.7825,
        "y": 21.0308
      },
      {
        "id": 14,
        "name": "Trung Hòa – Trần Duy Hưng",
        "e": 3600,
        "l": 14700,
        "s": 360,
        "x": 105.8018,
        "y": 21.0085
      },
      {
        "id": 15,
        "name": "Láng Hạ – Thành Công",
        "e": 3300,
        "l": 14400,
        "s": 300,
        "x": 105.8152,
        "y": 21.0158
      },
      {
        "id": 16,
        "name": "Thái Hà – Chùa Bộc",
        "e": 5400,
        "l": 16800,
        "s": 360,
        "x": 105.8242,
        "y": 21.0092
      },
      {
        "id": 17,
        "name": "Xã Đàn – Ô Chợ Dừa",
        "e": 6000,
        "l": 17400,
        "s": 300,
        "x": 105.8308,
        "y": 21.0175
      },
      {
        "id": 18,
        "name": "Nguyễn Trãi – Ngã Tư Sở",
        "e": 5100,
        "l": 16500,
        "s": 420,
        "x": 105.8195,
        "y": 21.0028
      },
      {
        "id": 19,
        "name": "Lê Văn Lương – Nhân Chính",
        "e": 4200,
        "l": 15300,
        "s": 300,
        "x": 105.8055,
        "y": 21.0038
      },
      {
        "id": 20,
        "name": "Vũ Trọng Phụng – Thanh Xuân",
        "e": 4500,
        "l": 15600,
        "s": 360,
        "x": 105.8082,
        "y": 20.9968
      },
      {
        "id": 21,
        "name": "Linh Đàm – Giải Phóng",
        "e": 7800,
        "l": 19200,
        "s": 420,
        "x": 105.8398,
        "y": 20.9685
      },
      {
        "id": 22,
        "name": "Tân Mai – Trương Định",
        "e": 8400,
        "l": 20100,
        "s": 300,
        "x": 105.8482,
        "y": 20.9852
      },
      {
        "id": 23,
        "name": "Times City – Minh Khai",
        "e": 9000,
        "l": 20700,
        "s": 480,
        "x": 105.8682,
        "y": 20.9958
      },
      {
        "id": 24,
        "name": "Bạch Mai – Thanh Nhàn",
        "e": 7200,
        "l": 18600,
        "s": 300,
        "x": 105.8522,
        "y": 21.0032
      },
      {
        "id": 25,
        "name": "Trần Khát Chân – Lò Đúc",
        "e": 9900,
        "l": 21600,
        "s": 300,
        "x": 105.8582,
        "y": 21.0085
      }
    ]
  },
  {
    "name": "hcmc_central_25",
    "title": "TP.HCM Central Delivery (25 stops)",
    "city": "TP. Hồ Chí Minh",
    "description": "Depot near Bến Thành (Q1) covering 25 drops across Q1, Q3, Q4, Q5, Q7, Q10, Bình Thạnh, Phú Nhuận, Tân Bình, and Thảo Điền (feasible under both Euclid Debug & Real Road).",
    "n": 25,
    "routeMode": "closed",
    "startTimeSec": SHIFT_START_0800,
    "center": [
      106.695,
      10.7769
    ],
    "zoom": 12.1,
    "defaultSpeedKmh": 30,
    "defaultCircuity": 1,
    "nodes": [
      {
        "id": 0,
        "name": "Kho Trung Tâm Quận 1",
        "e": 0,
        "l": 17100,
        "s": 0,
        "x": 106.7009,
        "y": 10.7769
      },
      {
        "id": 1,
        "name": "Chợ Bến Thành",
        "e": 0,
        "l": 7800,
        "s": 300,
        "x": 106.698,
        "y": 10.7725
      },
      {
        "id": 2,
        "name": "Nhà Thờ Đức Bà – Q1",
        "e": 11400,
        "l": 21900,
        "s": 300,
        "x": 106.699,
        "y": 10.7798
      },
      {
        "id": 3,
        "name": "Nguyễn Thị Minh Khai – Đa Kao",
        "e": 3600,
        "l": 14100,
        "s": 360,
        "x": 106.7025,
        "y": 10.7882
      },
      {
        "id": 4,
        "name": "Võ Văn Tần – Quận 3",
        "e": 11100,
        "l": 21600,
        "s": 300,
        "x": 106.6895,
        "y": 10.7762
      },
      {
        "id": 5,
        "name": "Hai Bà Trưng – Tân Định",
        "e": 5700,
        "l": 16200,
        "s": 360,
        "x": 106.6908,
        "y": 10.7905
      },
      {
        "id": 6,
        "name": "Phan Xích Long – Phú Nhuận",
        "e": 5100,
        "l": 15600,
        "s": 420,
        "x": 106.6885,
        "y": 10.7995
      },
      {
        "id": 7,
        "name": "Nguyễn Văn Trỗi – Phú Nhuận",
        "e": 6300,
        "l": 16800,
        "s": 300,
        "x": 106.6752,
        "y": 10.7958
      },
      {
        "id": 8,
        "name": "Cộng Hòa – Tân Bình",
        "e": 7800,
        "l": 18300,
        "s": 420,
        "x": 106.6528,
        "y": 10.8015
      },
      {
        "id": 9,
        "name": "Hoàng Văn Thụ – Sân Bay",
        "e": 7200,
        "l": 17700,
        "s": 360,
        "x": 106.6645,
        "y": 10.8002
      },
      {
        "id": 10,
        "name": "Lê Văn Sỹ – Tân Bình",
        "e": 6600,
        "l": 17400,
        "s": 300,
        "x": 106.6708,
        "y": 10.7908
      },
      {
        "id": 11,
        "name": "Sư Vạn Hạnh – Quận 10",
        "e": 10200,
        "l": 21000,
        "s": 420,
        "x": 106.6685,
        "y": 10.7712
      },
      {
        "id": 12,
        "name": "3 Tháng 2 – Ngã Bảy",
        "e": 9900,
        "l": 20400,
        "s": 300,
        "x": 106.6748,
        "y": 10.7662
      },
      {
        "id": 13,
        "name": "An Dương Vương – Quận 5",
        "e": 9300,
        "l": 19800,
        "s": 360,
        "x": 106.6778,
        "y": 10.7582
      },
      {
        "id": 14,
        "name": "Chợ Lớn – Nguyễn Trãi Q5",
        "e": 8700,
        "l": 19200,
        "s": 420,
        "x": 106.6602,
        "y": 10.7535
      },
      {
        "id": 15,
        "name": "Võ Văn Kiệt – Bến Chương Dương",
        "e": 0,
        "l": 8100,
        "s": 300,
        "x": 106.6922,
        "y": 10.7628
      },
      {
        "id": 16,
        "name": "Bến Vân Đồn – Quận 4",
        "e": 600,
        "l": 11100,
        "s": 360,
        "x": 106.7015,
        "y": 10.7642
      },
      {
        "id": 17,
        "name": "Nguyễn Hữu Thọ – Him Lam Q7",
        "e": 0,
        "l": 9000,
        "s": 420,
        "x": 106.7012,
        "y": 10.7422
      },
      {
        "id": 18,
        "name": "Nguyễn Văn Linh – Phú Mỹ Hưng",
        "e": 0,
        "l": 9600,
        "s": 480,
        "x": 106.7178,
        "y": 10.7295
      },
      {
        "id": 19,
        "name": "Huỳnh Tấn Phát – Quận 7",
        "e": 0,
        "l": 10200,
        "s": 300,
        "x": 106.7275,
        "y": 10.7458
      },
      {
        "id": 20,
        "name": "Thủ Thiêm – Mai Chí Thọ",
        "e": 1500,
        "l": 11700,
        "s": 360,
        "x": 106.7245,
        "y": 10.7765
      },
      {
        "id": 21,
        "name": "Thảo Điền – Xuân Thủy",
        "e": 2100,
        "l": 12600,
        "s": 420,
        "x": 106.7335,
        "y": 10.8035
      },
      {
        "id": 22,
        "name": "Vinhomes Central Park",
        "e": 2700,
        "l": 13200,
        "s": 360,
        "x": 106.7218,
        "y": 10.7948
      },
      {
        "id": 23,
        "name": "Hàng Xanh – Điện Biên Phủ",
        "e": 4200,
        "l": 14700,
        "s": 300,
        "x": 106.7115,
        "y": 10.8012
      },
      {
        "id": 24,
        "name": "Bạch Đằng – Bình Thạnh",
        "e": 4800,
        "l": 15000,
        "s": 300,
        "x": 106.7038,
        "y": 10.8022
      },
      {
        "id": 25,
        "name": "Nguyễn Hữu Cảnh – Ba Son",
        "e": 3300,
        "l": 13800,
        "s": 300,
        "x": 106.7082,
        "y": 10.7852
      }
    ]
  },
  {
    "name": "vietnam_64_provinces",
    "title": "Việt Nam 64 Tỉnh Thành (National Logistics)",
    "city": "Việt Nam (64 Tỉnh Thành)",
    "description": "National mainland logistics tour covering all 63 provinces/cities + historic Hà Tây (Sơn Tây) from Depot Hà Nội, with time windows verified feasible for both Euclid Debug (50 km/h) and OSRM Real Road.",
    "n": 64,
    "routeMode": "closed",
    "startTimeSec": SHIFT_START_0800,
    "center": [
      106.2,
      16
    ],
    "zoom": 5.4,
    "defaultSpeedKmh": 50,
    "defaultCircuity": 1,
    "nodes": [
      {
        "id": 0,
        "name": "Kho Điều Phối Quốc Gia (Hà Nội)",
        "e": 0,
        "l": 507600,
        "s": 0,
        "x": 105.8902,
        "y": 21.0455
      },
      {
        "id": 1,
        "name": "Hà Nội (Hoàn Kiếm)",
        "e": 396000,
        "l": 463500,
        "s": 1200,
        "x": 105.8542,
        "y": 21.0285
      },
      {
        "id": 2,
        "name": "Hà Tây – Sơn Tây",
        "e": 19800,
        "l": 54000,
        "s": 1200,
        "x": 105.505,
        "y": 21.139
      },
      {
        "id": 3,
        "name": "Vĩnh Phúc (Vĩnh Yên)",
        "e": 18000,
        "l": 51300,
        "s": 1200,
        "x": 105.5967,
        "y": 21.3089
      },
      {
        "id": 4,
        "name": "Phú Thọ (Việt Trì)",
        "e": 15300,
        "l": 48600,
        "s": 1200,
        "x": 105.4019,
        "y": 21.3227
      },
      {
        "id": 5,
        "name": "Tuyên Quang",
        "e": 6300,
        "l": 38700,
        "s": 1200,
        "x": 105.2142,
        "y": 21.8236
      },
      {
        "id": 6,
        "name": "Hà Giang",
        "e": 69300,
        "l": 102600,
        "s": 1200,
        "x": 104.9836,
        "y": 22.8233
      },
      {
        "id": 7,
        "name": "Yên Bái",
        "e": 9900,
        "l": 42300,
        "s": 1200,
        "x": 104.8986,
        "y": 21.7051
      },
      {
        "id": 8,
        "name": "Lào Cai",
        "e": 59400,
        "l": 93600,
        "s": 1500,
        "x": 103.9707,
        "y": 22.4856
      },
      {
        "id": 9,
        "name": "Lai Châu",
        "e": 54000,
        "l": 88200,
        "s": 1200,
        "x": 103.4703,
        "y": 22.3862
      },
      {
        "id": 10,
        "name": "Điện Biên (Điện Biên Phủ)",
        "e": 44100,
        "l": 78300,
        "s": 1500,
        "x": 103.0169,
        "y": 21.386
      },
      {
        "id": 11,
        "name": "Sơn La",
        "e": 36000,
        "l": 70200,
        "s": 1200,
        "x": 103.9188,
        "y": 21.3256
      },
      {
        "id": 12,
        "name": "Hòa Bình",
        "e": 24300,
        "l": 57600,
        "s": 1200,
        "x": 105.3376,
        "y": 20.8172
      },
      {
        "id": 13,
        "name": "Thái Nguyên",
        "e": 900,
        "l": 32400,
        "s": 1200,
        "x": 105.8482,
        "y": 21.5942
      },
      {
        "id": 14,
        "name": "Bắc Kạn",
        "e": 81000,
        "l": 112500,
        "s": 1200,
        "x": 105.8348,
        "y": 22.147
      },
      {
        "id": 15,
        "name": "Cao Bằng",
        "e": 87300,
        "l": 118800,
        "s": 1200,
        "x": 106.2579,
        "y": 22.6657
      },
      {
        "id": 16,
        "name": "Lạng Sơn",
        "e": 94500,
        "l": 127800,
        "s": 1500,
        "x": 106.7615,
        "y": 21.8537
      },
      {
        "id": 17,
        "name": "Bắc Giang",
        "e": 0,
        "l": 27900,
        "s": 1200,
        "x": 106.1975,
        "y": 21.2731
      },
      {
        "id": 18,
        "name": "Bắc Ninh",
        "e": 0,
        "l": 25200,
        "s": 1200,
        "x": 106.0763,
        "y": 21.1861
      },
      {
        "id": 19,
        "name": "Quảng Ninh (Hạ Long)",
        "e": 104400,
        "l": 136800,
        "s": 1500,
        "x": 107.0734,
        "y": 20.9505
      },
      {
        "id": 20,
        "name": "Hải Phòng",
        "e": 108000,
        "l": 141300,
        "s": 1800,
        "x": 106.6881,
        "y": 20.8449
      },
      {
        "id": 21,
        "name": "Hải Dương",
        "e": 112500,
        "l": 145800,
        "s": 1200,
        "x": 106.3309,
        "y": 20.9373
      },
      {
        "id": 22,
        "name": "Hưng Yên",
        "e": 116100,
        "l": 150300,
        "s": 1200,
        "x": 106.0511,
        "y": 20.6464
      },
      {
        "id": 23,
        "name": "Thái Bình",
        "e": 119700,
        "l": 153900,
        "s": 1200,
        "x": 106.3422,
        "y": 20.4463
      },
      {
        "id": 24,
        "name": "Hà Nam (Phủ Lý)",
        "e": 391500,
        "l": 458100,
        "s": 1200,
        "x": 105.913,
        "y": 20.5411
      },
      {
        "id": 25,
        "name": "Nam Định",
        "e": 122400,
        "l": 156600,
        "s": 1200,
        "x": 106.1621,
        "y": 20.4388
      },
      {
        "id": 26,
        "name": "Ninh Bình",
        "e": 125100,
        "l": 159300,
        "s": 1200,
        "x": 105.9745,
        "y": 20.2506
      },
      {
        "id": 27,
        "name": "Thanh Hóa",
        "e": 384300,
        "l": 450900,
        "s": 1500,
        "x": 105.7852,
        "y": 19.8067
      },
      {
        "id": 28,
        "name": "Nghệ An (Vinh)",
        "e": 376200,
        "l": 440100,
        "s": 1500,
        "x": 105.6813,
        "y": 18.6796
      },
      {
        "id": 29,
        "name": "Hà Tĩnh",
        "e": 372600,
        "l": 435600,
        "s": 1200,
        "x": 105.9057,
        "y": 18.3428
      },
      {
        "id": 30,
        "name": "Quảng Bình (Đồng Hới)",
        "e": 145800,
        "l": 183600,
        "s": 1200,
        "x": 106.6223,
        "y": 17.4676
      },
      {
        "id": 31,
        "name": "Quảng Trị (Đông Hà)",
        "e": 359100,
        "l": 419400,
        "s": 1200,
        "x": 107.1003,
        "y": 16.8163
      },
      {
        "id": 32,
        "name": "Thừa Thiên Huế",
        "e": 353700,
        "l": 413100,
        "s": 1500,
        "x": 107.5909,
        "y": 16.4637
      },
      {
        "id": 33,
        "name": "Đà Nẵng",
        "e": 160200,
        "l": 202500,
        "s": 1800,
        "x": 108.2022,
        "y": 16.0544
      },
      {
        "id": 34,
        "name": "Quảng Nam (Tam Kỳ)",
        "e": 164700,
        "l": 207900,
        "s": 1200,
        "x": 108.474,
        "y": 15.5736
      },
      {
        "id": 35,
        "name": "Quảng Ngãi",
        "e": 169200,
        "l": 213300,
        "s": 1200,
        "x": 108.8044,
        "y": 15.1214
      },
      {
        "id": 36,
        "name": "Bình Định (Quy Nhơn)",
        "e": 178200,
        "l": 225900,
        "s": 1500,
        "x": 109.2197,
        "y": 13.783
      },
      {
        "id": 37,
        "name": "Phú Yên (Tuy Hòa)",
        "e": 184500,
        "l": 233100,
        "s": 1200,
        "x": 109.3086,
        "y": 13.0955
      },
      {
        "id": 38,
        "name": "Khánh Hòa (Nha Trang)",
        "e": 191700,
        "l": 241200,
        "s": 1500,
        "x": 109.1967,
        "y": 12.2388
      },
      {
        "id": 39,
        "name": "Ninh Thuận (Phan Rang)",
        "e": 198000,
        "l": 247500,
        "s": 1200,
        "x": 108.992,
        "y": 11.5679
      },
      {
        "id": 40,
        "name": "Bình Thuận (Phan Thiết)",
        "e": 213300,
        "l": 264600,
        "s": 1500,
        "x": 108.1021,
        "y": 10.9289
      },
      {
        "id": 41,
        "name": "Kon Tum",
        "e": 334800,
        "l": 394200,
        "s": 1200,
        "x": 108.0005,
        "y": 14.3498
      },
      {
        "id": 42,
        "name": "Gia Lai (Pleiku)",
        "e": 330300,
        "l": 390600,
        "s": 1500,
        "x": 108.0005,
        "y": 13.9833
      },
      {
        "id": 43,
        "name": "Đắk Lắk (Buôn Ma Thuột)",
        "e": 318600,
        "l": 378000,
        "s": 1500,
        "x": 108.0378,
        "y": 12.6662
      },
      {
        "id": 44,
        "name": "Đắk Nông (Gia Nghĩa)",
        "e": 312300,
        "l": 370800,
        "s": 1200,
        "x": 107.6909,
        "y": 11.9982
      },
      {
        "id": 45,
        "name": "Lâm Đồng (Đà Lạt)",
        "e": 204300,
        "l": 254700,
        "s": 1500,
        "x": 108.4583,
        "y": 11.9404
      },
      {
        "id": 46,
        "name": "Bình Phước (Đồng Xoài)",
        "e": 306000,
        "l": 362700,
        "s": 1200,
        "x": 106.8902,
        "y": 11.535
      },
      {
        "id": 47,
        "name": "Tây Ninh",
        "e": 297900,
        "l": 354600,
        "s": 1200,
        "x": 106.0983,
        "y": 11.3352
      },
      {
        "id": 48,
        "name": "Bình Dương (Thủ Dầu Một)",
        "e": 230400,
        "l": 283500,
        "s": 1500,
        "x": 106.6519,
        "y": 10.9805
      },
      {
        "id": 49,
        "name": "Đồng Nai (Biên Hòa)",
        "e": 226800,
        "l": 279900,
        "s": 1500,
        "x": 106.8427,
        "y": 10.9574
      },
      {
        "id": 50,
        "name": "Bà Rịa – Vũng Tàu",
        "e": 221400,
        "l": 274500,
        "s": 1500,
        "x": 107.168,
        "y": 10.502
      },
      {
        "id": 51,
        "name": "TP. Hồ Chí Minh",
        "e": 233100,
        "l": 287100,
        "s": 1800,
        "x": 106.7009,
        "y": 10.7769
      },
      {
        "id": 52,
        "name": "Long An (Tân An)",
        "e": 237600,
        "l": 290700,
        "s": 1200,
        "x": 106.4137,
        "y": 10.5359
      },
      {
        "id": 53,
        "name": "Tiền Giang (Mỹ Tho)",
        "e": 240300,
        "l": 293400,
        "s": 1200,
        "x": 106.35,
        "y": 10.36
      },
      {
        "id": 54,
        "name": "Bến Tre",
        "e": 242100,
        "l": 296100,
        "s": 1200,
        "x": 106.3755,
        "y": 10.2434
      },
      {
        "id": 55,
        "name": "Trà Vinh",
        "e": 245700,
        "l": 299700,
        "s": 1200,
        "x": 106.3452,
        "y": 9.9347
      },
      {
        "id": 56,
        "name": "Vĩnh Long",
        "e": 249300,
        "l": 304200,
        "s": 1200,
        "x": 105.9722,
        "y": 10.2537
      },
      {
        "id": 57,
        "name": "Đồng Tháp (Cao Lãnh)",
        "e": 287100,
        "l": 345600,
        "s": 1200,
        "x": 105.6331,
        "y": 10.4592
      },
      {
        "id": 58,
        "name": "An Giang (Long Xuyên)",
        "e": 283500,
        "l": 342900,
        "s": 1500,
        "x": 105.4352,
        "y": 10.3864
      },
      {
        "id": 59,
        "name": "Kiên Giang (Rạch Giá)",
        "e": 278100,
        "l": 337500,
        "s": 1500,
        "x": 105.0809,
        "y": 10.0125
      },
      {
        "id": 60,
        "name": "Cần Thơ",
        "e": 252900,
        "l": 308700,
        "s": 1800,
        "x": 105.7851,
        "y": 10.0452
      },
      {
        "id": 61,
        "name": "Hậu Giang (Vị Thanh)",
        "e": 257400,
        "l": 313200,
        "s": 1200,
        "x": 105.4671,
        "y": 9.7845
      },
      {
        "id": 62,
        "name": "Sóc Trăng",
        "e": 262800,
        "l": 318600,
        "s": 1200,
        "x": 105.9739,
        "y": 9.6025
      },
      {
        "id": 63,
        "name": "Bạc Liêu",
        "e": 266400,
        "l": 323100,
        "s": 1200,
        "x": 105.7244,
        "y": 9.294
      },
      {
        "id": 64,
        "name": "Cà Mau",
        "e": 270000,
        "l": 328500,
        "s": 1500,
        "x": 105.1524,
        "y": 9.1769
      }
    ]
  }
];

function resolveProvincesDir(): string | null {
  const candidates = [
    process.env.DATA_ROOT ? path.join(process.env.DATA_ROOT, "geo", "provinces") : "",
    path.resolve(__dirname, "../../../../data/geo/provinces"),
    path.resolve(__dirname, "../../../data/geo/provinces"),
    path.resolve(process.cwd(), "data/geo/provinces"),
    path.resolve(process.cwd(), "../../data/geo/provinces"),
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

let cachedAllPresets: GeoPresetDetail[] | null = null;
let cachedPresetMap: Map<string, GeoPresetDetail> | null = null;

function ensureLoadedPresets(): {
  list: GeoPresetDetail[];
  byName: Map<string, GeoPresetDetail>;
} {
  if (cachedAllPresets && cachedPresetMap) {
    return { list: cachedAllPresets, byName: cachedPresetMap };
  }

  const provincePresets: GeoPresetDetail[] = [];
  const provincesDir = resolveProvincesDir();
  if (provincesDir) {
    const files = fs
      .readdirSync(provincesDir)
      .filter((f) => /^vn_\d+.*\.json$/i.test(f))
      .sort();
    for (const file of files) {
      const raw = JSON.parse(fs.readFileSync(path.join(provincesDir, file), "utf8"));
      const parsed = GeoPresetDetailSchema.safeParse(raw);
      if (parsed.success) {
        provincePresets.push(parsed.data);
      }
    }
  }

  cachedAllPresets = [...FEATURED_GEO_PRESETS, ...provincePresets];
  cachedPresetMap = new Map(cachedAllPresets.map((p) => [p.name, p]));
  return { list: cachedAllPresets, byName: cachedPresetMap };
}

export function listGeoPresets(): GeoPresetSummary[] {
  return ensureLoadedPresets().list.map(({
    nodes: _nodes,
    defaultSpeedKmh: _speed,
    defaultCircuity: _circuity,
    ...summary
  }) => summary);
}

export function getGeoPreset(name: string): GeoPresetDetail | null {
  return ensureLoadedPresets().byName.get(name) ?? null;
}
