import { ImageResponse } from "next/og";

export const alt = "TSPTW Studio";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#1A0F12",
          padding: "56px 64px",
          fontFamily: "sans-serif",
          position: "relative",
          color: "#F7EDF0",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "6px",
            backgroundColor: "#C8102E",
            display: "flex",
          }}
        />

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <svg
              width="52"
              height="52"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect width="32" height="32" rx="8" fill="#C8102E" />
              <path
                d="M9 9V23"
                stroke="#FCE8EC"
                strokeOpacity="0.48"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeDasharray="2 2.2"
              />
              <path
                d="M9 9H23L9 23H23"
                stroke="#FFFFFF"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M15.2 6.9L17.4 9L15.2 11.1"
                stroke="#FFFFFF"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="6.4"
                y="6.4"
                width="5.2"
                height="5.2"
                rx="0.8"
                transform="rotate(45 9 9)"
                fill="#FFFFFF"
              />
              <circle cx="23" cy="9" r="2.6" fill="#FFFFFF" />
              <circle cx="9" cy="23" r="2.6" fill="#FCE8EC" />
              <circle cx="23" cy="23" r="2.8" fill="#FDE68A" />
            </svg>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span
                style={{
                  fontSize: "26px",
                  fontWeight: 700,
                  color: "#F7EDF0",
                  letterSpacing: "-0.02em",
                }}
              >
                TSPTW Studio
              </span>
              <span style={{ fontSize: "15px", color: "#C6B1B6" }}>
                Hanoi University of Science and Technology
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "8px 18px",
              borderRadius: "999px",
              backgroundColor: "rgba(200, 16, 46, 0.25)",
              border: "1px solid rgba(253, 164, 175, 0.4)",
              color: "#FDA4AF",
              fontSize: "16px",
              fontWeight: 600,
              letterSpacing: "0.04em",
            }}
          >
            HUST · IT4663
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "48px",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: "600px",
              gap: "20px",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: "66px",
                fontWeight: 700,
                lineHeight: 1.06,
                letterSpacing: "-0.03em",
                color: "#F7EDF0",
              }}
            >
              TSPTW Studio
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "26px",
                lineHeight: 1.38,
                color: "#C6B1B6",
              }}
            >
              ALNS-4VND-EP · Open &amp; Closed Time-Window Route Optimization
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                marginTop: "8px",
              }}
            >
              {["C++20 Solver Engine", "64-Province OSRM Maps", "Live SSE Replay"].map(
                (label) => (
                  <div
                    key={label}
                    style={{
                      display: "flex",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      backgroundColor: "#2F1D22",
                      border: "1px solid rgba(255, 232, 236, 0.14)",
                      color: "#F7EDF0",
                      fontSize: "15px",
                      fontWeight: 500,
                    }}
                  >
                    {label}
                  </div>
                ),
              )}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: "420px",
              height: "310px",
              borderRadius: "20px",
              backgroundColor: "#231519",
              border: "1px solid rgba(255, 232, 236, 0.14)",
              padding: "20px",
              justifyContent: "space-between",
            }}
          >
            <svg
              width="380"
              height="185"
              viewBox="0 0 380 185"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <line x1="0" y1="45" x2="380" y2="45" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <line x1="0" y1="95" x2="380" y2="95" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <line x1="0" y1="145" x2="380" y2="145" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <line x1="95" y1="0" x2="95" y2="185" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <line x1="190" y1="0" x2="190" y2="185" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <line x1="285" y1="0" x2="285" y2="185" stroke="rgba(255,232,236,0.07)" strokeWidth="1" />
              <circle cx="282" cy="136" r="24" fill="#FDE68A" fillOpacity="0.16" />
              <path
                d="M46 95L120 42L214 52L224 122L134 146L282 136L338 78"
                stroke="#C8102E"
                strokeOpacity="0.35"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M46 95L120 42L214 52L224 122L134 146L282 136L338 78"
                stroke="#FB7185"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M46 95L338 78"
                stroke="rgba(255,232,236,0.2)"
                strokeWidth="1.4"
                strokeDasharray="4 4"
              />
              <rect
                x="35"
                y="84"
                width="22"
                height="22"
                rx="3"
                transform="rotate(45 46 95)"
                fill="#F7EDF0"
                stroke="#C8102E"
                strokeWidth="2.4"
              />
              <circle cx="120" cy="42" r="8" fill="#2F1D22" stroke="#FDA4AF" strokeWidth="2.5" />
              <circle cx="214" cy="52" r="8" fill="#2F1D22" stroke="#4ADE80" strokeWidth="2.5" />
              <circle cx="224" cy="122" r="8" fill="#2F1D22" stroke="#FDA4AF" strokeWidth="2.5" />
              <circle cx="134" cy="146" r="8" fill="#2F1D22" stroke="#4ADE80" strokeWidth="2.5" />
              <circle cx="282" cy="136" r="9" fill="#2F1D22" stroke="#FDE68A" strokeWidth="2.6" />
              <circle cx="338" cy="78" r="8" fill="#2F1D22" stroke="#4ADE80" strokeWidth="2.5" />
            </svg>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                backgroundColor: "#1A0F12",
                borderRadius: "12px",
                padding: "14px 16px",
                border: "1px solid rgba(255, 232, 236, 0.1)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "120px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.14)",
                    display: "flex",
                  }}
                >
                  <div
                    style={{
                      width: "62%",
                      height: "8px",
                      borderRadius: "999px",
                      backgroundColor: "#4ADE80",
                      display: "flex",
                    }}
                  />
                </div>
                <div
                  style={{
                    width: "140px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.08)",
                    display: "flex",
                  }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "84px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.08)",
                    display: "flex",
                  }}
                />
                <div
                  style={{
                    width: "164px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.14)",
                    display: "flex",
                  }}
                >
                  <div
                    style={{
                      width: "54%",
                      height: "8px",
                      borderRadius: "999px",
                      backgroundColor: "#C8102E",
                      display: "flex",
                    }}
                  />
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "178px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.08)",
                    display: "flex",
                  }}
                />
                <div
                  style={{
                    width: "120px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255,232,236,0.14)",
                    display: "flex",
                  }}
                >
                  <div
                    style={{
                      width: "68%",
                      height: "8px",
                      borderRadius: "999px",
                      backgroundColor: "#FDE68A",
                      display: "flex",
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 232, 236, 0.12)",
            paddingTop: "18px",
            fontSize: "16px",
            color: "#C6B1B6",
          }}
        >
          <span>Research &amp; Engineering Platform · Time-Window Verification</span>
          <span style={{ color: "#FDA4AF", fontWeight: 600 }}>tsptw.hust.edu.vn</span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
