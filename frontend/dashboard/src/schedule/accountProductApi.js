import { api } from "@/api";

const root = "/api/schedules";
const periods = id => `${root}/accounts/${encodeURIComponent(id)}/product-periods`;
const options = () => ({ signal: AbortSignal.timeout(20000) });
async function data(promise) {
  const response = await promise;
  if (!response || response.data == null) throw new Error("PRODUCT_RESPONSE_INVALID");
  return response.data;
}
export const accountProductApi = {
  products: () => data(api.get(`${root}/operating-products`, options())),
  create: name => data(api.post(`${root}/operating-products`, { name }, options())),
  rename: (id, name) => data(api.patch(`${root}/operating-products/${id}`, { name }, options())),
  read: id => data(api.get(periods(id), options())),
  preview: (id, operation) => data(api.post(`${periods(id)}/preview`, { operation }, options())),
  apply: (id, payload) => data(api.post(`${periods(id)}/apply`, payload, options())),
};
