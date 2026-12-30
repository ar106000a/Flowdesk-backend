import { Router } from "express";
import {
  getProjectTimeSummary,
  getUnbilledTime,
} from "../controllers/time/timeController.js";

// mergeParams: true — projectId comes from the parent project router
// authenticate + authorizeProject already ran in project.js before this mounts
const router = Router({ mergeParams: true });

router.get("/", getProjectTimeSummary);
router.get("/unbilled", getUnbilledTime);

export default router;
