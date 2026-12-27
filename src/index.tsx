import { createRoot } from "react-dom/client";
import App from "./App";
import { PreferencesProvider } from "./ui/Preferences";
import "./styles.css";
import "./ui/macInspector.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");
createRoot(root).render(<PreferencesProvider><App /></PreferencesProvider>);
