import express from "express";
import * as alertController from "../controllers/alertController.js";

const router = express.Router();

router.get("/:companyId/alerts/low-stock", alertController.getLowStockAlerts);
router.get("/:companyId/alerts/summary", alertController.getAlertSummary);

export default router;
