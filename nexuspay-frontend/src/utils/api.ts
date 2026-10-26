const API_BASE_URL = '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(method: string, endpoint: string, data?: any): Promise<T> {
  const token = localStorage.getItem('nexus_auth_token');
  
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const options: RequestInit = {
    method,
    headers,
  };

  if (data) {
    options.body = JSON.stringify(data);
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, options);
  const responseData = await response.json();

  if (!response.ok) {
    if (response.status === 401 && endpoint !== '/merchants/login') {
      // Auto logout on unauthorized
      localStorage.removeItem('nexus_auth_token');
      window.location.href = '/login';
    }
    throw new ApiError(
      response.status, 
      responseData.error?.code || 'UNKNOWN', 
      responseData.error?.description || 'An unknown error occurred'
    );
  }

  return responseData.data as T;
}

export const api = {
  get: <T>(endpoint: string) => request<T>('GET', endpoint),
  post: <T>(endpoint: string, data?: any) => request<T>('POST', endpoint, data),
  put: <T>(endpoint: string, data?: any) => request<T>('PUT', endpoint, data),
  delete: <T>(endpoint: string) => request<T>('DELETE', endpoint),
};
