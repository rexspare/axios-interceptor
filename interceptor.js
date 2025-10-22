// axiosClient.js
import defaultAxios from "axios";
import * as SecureStore from "expo-secure-store";
import store from "../reducers/configureStore";
import { apiUrlsNode } from "../../globals";
import { types } from "../redux/actionTypes";

const axios = defaultAxios.create({
  baseURL: apiUrlsNode.BASE_URL2,
  timeout: 30000,
  headers: { "content-type": "application/json", Accept: "application/json" },
});

let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => (error ? prom.reject(error) : prom.resolve(token)));
  failedQueue = [];
};

axios.interceptors.request.use(async (config) => {
  const user = await SecureStore.getItemAsync("user");
  if (user) config.headers["auth-token"] = JSON.parse(user).token;
  return config;
});

axios.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing)
        return new Promise((resolve, reject) => failedQueue.push({ resolve, reject }))
          .then((token) => {
            originalRequest.headers["auth-token"] = `${token}`;
            return axios(originalRequest);
          })
          .catch((err) => Promise.reject(err));

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const user = JSON.parse(await SecureStore.getItemAsync("user"));
        const refreshResponse = await defaultAxios.post(
          `/api/auth/refresh-token`,
          {},
          { headers: { "auth-token": user.refreshToken } }
        );

        const newAccessToken = refreshResponse.data.accessToken;
        await SecureStore.setItemAsync("user", JSON.stringify({ ...user, token: newAccessToken }));

        processQueue(null, newAccessToken);
        originalRequest.headers["auth-token"] = `${newAccessToken}`;
        return axios(originalRequest);
      } catch (refreshError) {
        store.dispatch({ type: types.USER_STATE_CHANGE, currentUser: null, loaded: true });
        await SecureStore.deleteItemAsync("user");
        processQueue(refreshError, null);
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default axios;
