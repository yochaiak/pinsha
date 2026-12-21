import { scanText } from "../src/playground/scan.ts";
self.onmessage = ({ data }) => self.postMessage(scanText(data));
