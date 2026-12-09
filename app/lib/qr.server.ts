import QRCode from "qrcode";

export function qrSvg(payload: string) {
  return QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 0, color: { dark: "#111111", light: "#ffffff" } });
}
