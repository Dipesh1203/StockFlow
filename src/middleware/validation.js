import Joi from "joi";

const schemas = {
  createProduct: Joi.object({
    name: Joi.string().required(),
    sku: Joi.string().required(),
    price: Joi.number().positive().required(),
    warehouseId: Joi.number().integer().required(),
    initialQuantity: Joi.number().integer().min(0).required(),
  }),

  updateProduct: Joi.object({
    name: Joi.string(),
    price: Joi.number().positive(),
    lowStockThreshold: Joi.number().integer().min(0),
  }),

  updateInventory: Joi.object({
    quantity: Joi.number().integer().required(),
    reason: Joi.string(),
  }),
};

const validate = (schema) => (req, res, next) => {
  const { error, value } = schema.validate(req.body);

  if (error) {
    return res.status(400).json({
      error: error.details.map((d) => d.message).join(", "),
    });
  }

  req.validatedData = value;
  next();
};

export const validateCreateProduct = validate(schemas.createProduct);
export const validateUpdateProduct = validate(schemas.updateProduct);
export const validateUpdateInventory = validate(schemas.updateInventory);
