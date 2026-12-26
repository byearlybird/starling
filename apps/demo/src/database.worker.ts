import { serve } from "@starlingdb/worker/serve";
import { databases } from "./database";

serve(databases);
