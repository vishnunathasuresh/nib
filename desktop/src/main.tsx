import { createRoot } from "react-dom/client"
import { App } from "./app"
import { loadApi } from "./lib/ipc"
import "./index.css"

void loadApi().then(({ api, preview }) => {
  createRoot(document.getElementById("root")!).render(<App api={api} preview={preview} />)
})
