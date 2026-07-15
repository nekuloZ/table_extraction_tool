const {
  normalizeQianchuanPlanId,
  normalizeQianchuanPlanInput,
  qianchuanPlanError,
  serializeQianchuanPlan,
} = require("../domain/qianchuan-plan");

function createQianchuanPlanService({ repository }) {
  return {
    async listPlans() {
      return (await repository.listPlans()).map(serializeQianchuanPlan);
    },

    async createPlan(input = {}) {
      const normalized = normalizeQianchuanPlanInput(input);
      try {
        return serializeQianchuanPlan(await repository.createPlan(normalized));
      } catch (error) {
        if (error?.code === "23505") {
          throw qianchuanPlanError("这个千川计划已经添加过了", 409);
        }
        throw error;
      }
    },

    async updatePlan(value, input = {}) {
      const id = normalizeQianchuanPlanId(value);
      const normalized = normalizeQianchuanPlanInput(input);
      try {
        const updated = await repository.updatePlan(id, normalized);
        if (!updated) throw qianchuanPlanError("没有找到这条计划登记", 404);
        return serializeQianchuanPlan(updated);
      } catch (error) {
        if (error?.code === "23505") {
          throw qianchuanPlanError("这个千川计划已经添加过了", 409);
        }
        throw error;
      }
    },

    async deletePlan(value) {
      const id = normalizeQianchuanPlanId(value);
      const deleted = await repository.deletePlan(id);
      if (!deleted) throw qianchuanPlanError("没有找到这条计划登记", 404);
      return {
        ...serializeQianchuanPlan(deleted),
        deleted: true,
      };
    },
  };
}

module.exports = {
  createQianchuanPlanService,
};
