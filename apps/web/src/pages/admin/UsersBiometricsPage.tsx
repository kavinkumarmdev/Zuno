import React, { useState, useEffect, useRef } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Fingerprint,
  Camera,
  CheckCircle2,
  AlertCircle,
  Lock,
  Users,
  X,
  RefreshCw,
} from 'lucide-react';
import { usersApi, biometricsApi } from '../../services/ai-api.service';
import { enrollDeviceFingerprint, extractFaceDescriptorFromVideo } from '../../utils/mobileBiometrics';
import { useAuth } from '../../stores/auth-store';

export const UsersBiometricsPage: React.FC = () => {
  const { user, tenant, switchRole } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Registration Form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('EMPLOYEE');
  const [designation, setDesignation] = useState('');
  const [departmentName, setDepartmentName] = useState('Engineering');
  const [salary, setSalary] = useState('50000');

  // Biometric Face capture during registration
  const [cameraOpen, setCameraOpen] = useState(false);
  const [faceDescriptor, setFaceDescriptor] = useState<number[] | undefined>();
  const [faceSnapshot, setFaceSnapshot] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const list = await usersApi.listUsers();
      setUsers(list || []);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const openCamera = async () => {
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 100);
    } catch (err: any) {
      stopCamera();
      setFeedback({ type: 'error', text: `Camera error: ${err.message}` });
    }
  };

  const captureFaceForRegistration = () => {
    if (!videoRef.current) return;
    const { faceDescriptor: desc, faceSnapshot: snap } = extractFaceDescriptorFromVideo(videoRef.current);
    setFaceDescriptor(desc);
    setFaceSnapshot(snap);
    stopCamera();
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await usersApi.createUser({
        fullName,
        email,
        mobile,
        password,
        role,
        designation: designation || role,
        departmentName,
        salary: Number(salary) || 50000,
        faceDescriptor,
        faceSnapshot,
        deviceLabel: 'Admin Mobile Camera Enrollment',
      });
      setFeedback({
        type: 'success',
        text: `User "${res.user.fullName}" registered with role ${res.user.role}${res.biometricFaceEnrolled ? ' + Face Camera Data Saved!' : ''}. You can also enroll their Phone Fingerprint below.`,
      });
      setFullName('');
      setEmail('');
      setMobile('');
      setPassword('');
      setDesignation('');
      setFaceDescriptor(undefined);
      setFaceSnapshot(undefined);
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnrollFingerprintForUser = async (targetUserId: string, name: string) => {
    setFeedback(null);
    try {
      const opts = await biometricsApi.getWebAuthnRegisterOptions(targetUserId);
      const cred = await enrollDeviceFingerprint(opts);
      await biometricsApi.verifyWebAuthnRegistration({ ...cred, targetUserId });
      setFeedback({ type: 'success', text: `Phone Fingerprint enrolled for ${name}!` });
      await loadUsers();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="p-1 sm:p-2 max-w-7xl mx-auto space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-blue-600" />
            User Registration, RBAC &amp; Mobile Biometrics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Strictly tenant-isolated user provisioning with built-in phone Fingerprint &amp; Front Camera Face capture.
          </p>
        </div>

        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs">
          <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Tenant Boundary: {tenant?.tenantName || tenant?.id}
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
            Active Role: {user?.userType}
          </div>
        </div>
      </div>

      {/* Role-Based AI Security Tester */}
      {['OWNER', 'ADMIN'].includes((user?.userType || '').toUpperCase()) && (
        <div className="bg-slate-900 text-white rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
              Role-Based AI Security Mode (Same Tenant Only)
            </div>
            <div className="text-xs text-slate-300">
              Preview how the AI Copilot &amp; UI restrict access per role without leaking tenant data:
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['OWNER', 'HR_MANAGER', 'INVENTORY_MANAGER', 'FINANCE_MANAGER', 'EMPLOYEE'].map((r) => (
              <button
                key={r}
                onClick={() => switchRole(r)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  user?.userType === r
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm flex items-start gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Admin Register New User + Biometrics Form */}
      <form
        onSubmit={handleCreateUser}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
      >
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-blue-600" />
          Register New Employee / User (Inside Your Tenant)
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Priya Sharma"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Email *</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="priya@company.com"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Mobile</label>
            <input
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="+91 9876543210"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Password *</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 chars"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">RBAC Role *</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-semibold"
            >
              <option value="EMPLOYEE">EMPLOYEE (Own Attendance &amp; Payslips Only)</option>
              <option value="HR_MANAGER">HR_MANAGER (Employees, Payroll, Resumes)</option>
              <option value="INVENTORY_MANAGER">INVENTORY_MANAGER (Products &amp; Stock Only)</option>
              <option value="FINANCE_MANAGER">FINANCE_MANAGER (Invoices &amp; Payroll)</option>
              <option value="ADMIN">ADMIN (Full Tenant Access)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Designation</label>
            <input
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g. Software Developer"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Department</label>
            <input
              value={departmentName}
              onChange={(e) => setDepartmentName(e.target.value)}
              placeholder="Engineering"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Base Monthly Salary ₹</label>
            <input
              type="number"
              value={salary}
              onChange={(e) => setSalary(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
            />
          </div>
        </div>

        {/* Camera Face Capture Section during Admin Registration */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {faceSnapshot ? (
              <img src={faceSnapshot} alt="Enrolled face" className="w-14 h-14 rounded-xl object-cover border-2 border-emerald-500" />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center">
                <Camera className="w-6 h-6" />
              </div>
            )}
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Mobile / Webcam Face Enrollment (Optional at Registration)
              </div>
              <div className="text-[11px] text-slate-500">
                {faceDescriptor
                  ? '✅ Face biometric vector captured and ready to save with user!'
                  : 'Capture employee face using device camera for daily mobile attendance.'}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={openCamera}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{faceSnapshot ? 'Retake Face' : 'Capture Face Data'}</span>
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Register User</span>
            </button>
          </div>
        </div>

        {cameraOpen && (
          <div className="bg-slate-900 rounded-2xl p-4 text-white space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Position Face Inside Frame</span>
              <button type="button" onClick={stopCamera} className="p-1 bg-slate-800 rounded cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mx-auto max-w-xs aspect-[4/3] rounded-xl overflow-hidden bg-black">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
            </div>
            <div className="flex justify-center">
              <button
                type="button"
                onClick={captureFaceForRegistration}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer"
              >
                Capture Face Snapshot
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Tenant Users & Biometrics Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            Tenant Users &amp; Biometric Status ({users.length})
          </h3>
          <button onClick={loadUsers} className="text-xs text-blue-600 hover:underline cursor-pointer">
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Role (RBAC)</th>
                <th className="px-5 py-3">Employee Profile</th>
                <th className="px-5 py-3">Enrolled Biometrics</th>
                <th className="px-5 py-3">Enroll Fingerprint</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.length > 0 ? (
                users.map((u) => {
                  const hasFinger = (u.biometrics || []).some((b: any) => b.type === 'WEBAUTHN_FINGERPRINT');
                  const hasFace = (u.biometrics || []).some((b: any) => b.type === 'FACE_CAMERA');
                  return (
                    <tr key={u.id}>
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900 dark:text-white">{u.fullName}</div>
                        <div className="text-xs text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-mono text-xs font-bold">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {u.employee ? `${u.employee.employeeCode} • ${u.employee.designation}` : 'Linked'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${hasFinger ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                            Fingerprint: {hasFinger ? 'Yes' : 'No'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${hasFace ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-400'}`}>
                            Face: {hasFace ? 'Yes' : 'No'}
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          onClick={() => handleEnrollFingerprintForUser(u.id, u.fullName)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                        >
                          <Fingerprint className="w-3.5 h-3.5" />
                          <span>Enroll Device</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                    {loading ? 'Loading tenant users...' : 'No users found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
