// Server only. Makes the bundled seed the active game system until a live one
// is set (setDefaultSystem leaves a system already set alone), so server code
// that reads game data before or without the live system (a process whose
// database read failed, a page rendering beside the root layout) plays on the
// seed instead of failing. Imported for that effect by load.ts and
// route-helpers.ts, and by the test setup. Client code never imports this or
// "@/systems": the browser gets the live system from <SystemProvider>, and the
// seed JSON stays out of the client bundle (client-bundle.test.ts).

import { activeSystem } from "@/systems";
import { setDefaultSystem } from "@/systems/runtime";

setDefaultSystem(activeSystem);
