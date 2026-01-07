import { DataTypes } from "sequelize";
import { sequelize } from "../config/database.js";

const Company = sequelize.define(
  "Company",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
  },
  {
    tableName: "companies",
    timestamps: false,
  }
);

const Supplier = sequelize.define(
  "Supplier",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    companyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Company, key: "id" },
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
  },
  {
    tableName: "suppliers",
    timestamps: false,
  }
);

const Warehouse = sequelize.define(
  "Warehouse",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    companyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Company, key: "id" },
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
  },
  {
    tableName: "warehouses",
    timestamps: false,
  }
);

const Product = sequelize.define(
  "Product",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    companyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Company, key: "id" },
    },
    supplierId: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: Supplier, key: "id" },
    },
    sku: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    price: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
    },
    lowStockThreshold: {
      type: DataTypes.INTEGER,
      defaultValue: 10,
    },
    isBundle: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
  },
  {
    tableName: "products",
    timestamps: false,
    indexes: [{ unique: true, fields: ["companyId", "sku"] }],
  }
);

const Inventory = sequelize.define(
  "Inventory",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    productId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Product, key: "id" },
    },
    warehouseId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Warehouse, key: "id" },
    },
    quantity: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    lastSoldAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "inventory",
    timestamps: false,
    indexes: [{ unique: true, fields: ["productId", "warehouseId"] }],
  }
);

const InventoryLog = sequelize.define(
  "InventoryLog",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    inventoryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: Inventory, key: "id" },
    },
    changeAmount: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    reason: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: "inventory_log",
    timestamps: false,
  }
);

const BundleComponent = sequelize.define(
  "BundleComponent",
  {
    parentProductId: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      references: { model: Product, key: "id" },
    },
    childProductId: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      references: { model: Product, key: "id" },
    },
    quantityRequired: {
      type: DataTypes.INTEGER,
      defaultValue: 1,
    },
  },
  {
    tableName: "bundle_components",
    timestamps: false,
  }
);

Company.hasMany(Supplier, { foreignKey: "companyId", onDelete: "CASCADE" });
Supplier.belongsTo(Company, { foreignKey: "companyId" });

Company.hasMany(Product, { foreignKey: "companyId", onDelete: "CASCADE" });
Product.belongsTo(Company, { foreignKey: "companyId" });

Supplier.hasMany(Product, { foreignKey: "supplierId" });
Product.belongsTo(Supplier, { foreignKey: "supplierId" });

Company.hasMany(Warehouse, { foreignKey: "companyId", onDelete: "CASCADE" });
Warehouse.belongsTo(Company, { foreignKey: "companyId" });

Product.hasMany(Inventory, { foreignKey: "productId", onDelete: "CASCADE" });
Inventory.belongsTo(Product, { foreignKey: "productId" });

Warehouse.hasMany(Inventory, {
  foreignKey: "warehouseId",
  onDelete: "CASCADE",
});
Inventory.belongsTo(Warehouse, { foreignKey: "warehouseId" });

Inventory.hasMany(InventoryLog, {
  foreignKey: "inventoryId",
  onDelete: "CASCADE",
});
InventoryLog.belongsTo(Inventory, { foreignKey: "inventoryId" });

Product.hasMany(BundleComponent, {
  foreignKey: "parentProductId",
  onDelete: "CASCADE",
});
BundleComponent.belongsTo(Product, {
  foreignKey: "parentProductId",
  as: "parentProduct",
});

export {
  Company,
  Supplier,
  Warehouse,
  Product,
  Inventory,
  InventoryLog,
  BundleComponent,
};
