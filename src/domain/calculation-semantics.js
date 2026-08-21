const CALCULATION_STATUS = Object.freeze({
  COMPUTED: "computed",
  WAITING_INPUT: "waiting_input",
  NOT_COMPUTABLE: "not_computable",
});

function calculationState(status, reasonCode = null, dependencyKeys = []) {
  return {
    status,
    ...(reasonCode ? { reasonCode } : {}),
    ...(dependencyKeys.length ? { dependencyKeys: [...dependencyKeys] } : {}),
  };
}

function ratioCalculation({
  numerator,
  denominator,
  multiplier = 1,
  round = (value) => value,
  dependencyKeys = [],
}) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return {
      value: null,
      state: calculationState(
        CALCULATION_STATUS.WAITING_INPUT,
        "missing_dependency",
        dependencyKeys
      ),
    };
  }
  if (denominator === 0) {
    return {
      value: null,
      state: calculationState(
        CALCULATION_STATUS.NOT_COMPUTABLE,
        "zero_denominator",
        dependencyKeys
      ),
    };
  }
  return {
    value: round((numerator / denominator) * multiplier),
    state: calculationState(CALCULATION_STATUS.COMPUTED),
  };
}

function directCalculation({ value, dependencyKeys = [] }) {
  if (!Number.isFinite(value)) {
    return {
      value: null,
      state: calculationState(
        CALCULATION_STATUS.WAITING_INPUT,
        "missing_dependency",
        dependencyKeys
      ),
    };
  }
  return {
    value,
    state: calculationState(CALCULATION_STATUS.COMPUTED),
  };
}

module.exports = {
  CALCULATION_STATUS,
  calculationState,
  directCalculation,
  ratioCalculation,
};
