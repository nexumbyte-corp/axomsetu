import { api } from './api.js';

export const studentService = {
  // 1. Get Students List with Search, Filters, and Pagination
  getStudents: async (params = {}, options = {}) => {
    return await api.get('/students', { params, ...options });
  },
  listStudents: async (params = {}, options = {}) => {
    return await api.get('/students', { params, ...options });
  },

  // 2. Get Student Details by ID (Master + Enrollment History + Fee Structure)
  getStudent: async (studentId, academicYearId = null) => {
    const params = academicYearId ? { academicYearId } : {};
    return await api.get(`/students/${studentId}`, { params });
  },

  // 3. Create Student & Initial Enrollment
  createStudent: async (data) => {
    return await api.post('/students', data);
  },

  // 4. Update Student Master Profile
  updateStudentProfile: async (studentId, data) => {
    return await api.patch(`/students/${studentId}`, data);
  },

  // 4b. Update Student Admission Date
  updateAdmissionDate: async (studentId, data) => {
    return await api.patch(`/students/${studentId}/admission-date`, data);
  },

  // 5. Update Student Status
  updateStudentStatus: async (studentId, statusOrPayload) => {
    const payload = typeof statusOrPayload === 'string' ? { status: statusOrPayload } : statusOrPayload;
    return await api.patch(`/students/${studentId}/status`, payload);
  },

  // 6. Update Academic Enrollment
  updateEnrollment: async (studentId, enrollmentId, data) => {
    return await api.patch(`/students/${studentId}/enrollments/${enrollmentId}`, data);
  },

  // 7. Individual Student Promotion / Repeat
  promoteStudent: async (studentId, data) => {
    return await api.post(`/students/${studentId}/promote`, data);
  },

  // 8. Bulk Student Promotion
  bulkPromoteStudents: async (data) => {
    return await api.post('/students/promote-bulk', data);
  },

  // 9. Upload Student Photo (Cloudinary)
  uploadPhoto: async (formData) => {
    return await api.post('/students/upload-photo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  // 10. Hard Delete Student (Initial Stage Only)
  deleteStudentHard: async (studentId) => {
    return await api.delete(`/students/${studentId}`);
  },
  bulkDeleteStudentsHard: async (studentIds) => {
    return await api.post('/students/bulk-delete', { studentIds });
  },

  // 11. Mid-Session Transfer Preview
  getTransferPreview: async (studentId, params) => {
    return await api.get(`/students/${studentId}/transfer-preview`, { params });
  },

  // 12. Execute Mid-Session Transfer
  transferStudent: async (studentId, data) => {
    return await api.post(`/students/${studentId}/transfer`, data);
  },

  // 13. Get Mid-Session Transfer History
  getTransferHistory: async (studentId) => {
    return await api.get(`/students/${studentId}/transfer-history`);
  },

  // 14. Bulk Student Import Workflow
  parseImportFile: async (formData) => {
    return await api.post('/students/import/parse', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  selectImportWorksheet: async (jobId, sheetName) => {
    return await api.post(`/students/import/${jobId}/select-sheet`, { sheetName });
  },
  resolveImportConfigurations: async (jobId, data) => {
    return await api.post(`/students/import/${jobId}/resolve-config`, data);
  },
  validateImportData: async (jobId, data) => {
    return await api.post(`/students/import/${jobId}/validate`, data);
  },
  executeImportJob: async (jobId) => {
    return await api.post(`/students/import/${jobId}/execute`);
  },
  getImportJobStatus: async (jobId) => {
    return await api.get(`/students/import/${jobId}/status`);
  },
  downloadImportReport: async (jobId, type) => {
    return await api.get(`/students/import/${jobId}/report/${type}`, {
      responseType: 'blob',
    });
  },
};


