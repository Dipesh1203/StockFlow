import express from "express";
import * as productController from "../controllers/productController.js";
import {
  validateCreateProduct,
  validateUpdateProduct,
} from "../middleware/validation.js";

const router = express.Router();

router.post("/", validateCreateProduct, productController.createProduct);
router.get("/:productId", productController.getProduct);
router.get("/", productController.getProducts);
router.put(
  "/:productId",
  validateUpdateProduct,
  productController.updateProduct
);
router.delete("/:productId", productController.deleteProduct);

export default router;
