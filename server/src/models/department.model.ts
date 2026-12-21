import { model, Schema, Types, type HydratedDocument } from "mongoose";

export interface Department {
  clinicId: Types.ObjectId;
  name: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type DepartmentDocument = HydratedDocument<Department>;

const departmentSchema = new Schema<Department>(
  {
    clinicId: {
      type: Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000 },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: "departments" },
);

departmentSchema.index({ clinicId: 1, name: 1 }, { unique: true });
departmentSchema.index({ clinicId: 1, isActive: 1 });

export const DepartmentModel = model<Department>("Department", departmentSchema);
