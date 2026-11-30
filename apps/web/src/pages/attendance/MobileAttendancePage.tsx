import React, { useState, useEffect, useRef } from 'react';
import {
  Fingerprint,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  Smartphone,
  ShieldCheck,
  AlertCircle,
  LogIn,
  LogOut,
  Users,
  X,
  RefreshCw,
} from 'lucide-react';
import { attendanceApi, biometricsApi } from '../../services/ai-api.service';
import {
  enrollDeviceFingerprint,
  verifyDeviceFingerprint,
  extractFaceDescriptorFromVideo,
  isPlatformBiometricAvailable,
} from '../../utils/mobileBiometrics';
import { useAuth } from '../../stores/auth-store';

export const MobileAttendancePage: React.FC = () => {
  const { user } = useAuth();
  const [statusData, setStatusData] = useState<any>(null);
  const [bioStatus, setBioStatus] = useState<any>({ fingerprintEnrolled: false, faceEnrolled: false });
  const [teamLogs, setTeamLogs] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'my' | 'team'>('my');
  const [loading, setLoading] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [sensorSupported, setSensorSupported] = useState(true);

  // Camera state
  const [cameraMode, setCameraMode] = useState<'none' | 'enroll' | 'checkin' | 'checkout'>('none');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const isManagerOrAdmin = ['OWNER', 'ADMIN', 'MANAGER', 'HR_MANAGER'].includes(
    (user?.userType || '').toUpperCase(),
  );

  const loadAll = async () => {
    setLoading(true);
    try {
      const [myData, bio, sensorOk] = await Promise.all([
        attendanceApi.getMyStatus(),
        biometricsApi.getStatus().catch(() => ({ fingerprintEnrolled: false, faceEnrolled: false })),
        isPlatformBiometricAvailable(),
      ]);
      setStatusData(myData);
      setBioStatus(bio);
      setSensorSupported(sensorOk);

      if (isManagerOrAdmin) {
        const team = await attendanceApi.getTeamAttendance().catch(() => []);
        setTeamLogs(team || []);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to load attendance status' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraMode('none');
  };

  const openCamera = async (mode: 'enroll' | 'checkin' | 'checkout') => {
    setFeedback(null);
    setCameraMode(mode);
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
      setFeedback({
        type: 'error',
        text: `Unable to access phone front camera: ${err.message}. Please allow camera permission.`,
      });
    }
  };

  const getGeoCoords = async (): Promise<{ lat?: number; lng?: number }> => {
    if (!navigator.geolocation) return {};
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve({}),
        { timeout: 3000 },
      );
    });
  };

  const handleEnrollFingerprint = async () => {
    setFeedback(null);
    setBusyMsg('Waiting for phone fingerprint / Face ID sensor...');
    try {
      const options = await biometricsApi.getWebAuthnRegisterOptions();
      const cred = await enrollDeviceFingerprint(options);
      await biometricsApi.verifyWebAuthnRegistration(cred);
      setFeedback({ type: 'success', text: 'Phone Fingerprint / Biometric Passkey enrolled to your profile!' });
      await loadAll();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleFingerprintPunch = async (action: 'CHECK_IN' | 'CHECK_OUT') => {
    setFeedback(null);
    setBusyMsg('Touch your phone fingerprint sensor to mark attendance...');
    try {
      const authOpts = await biometricsApi.getWebAuthnAuthOptions();
      const assertion = await verifyDeviceFingerprint(authOpts);
      const geo = await getGeoCoords();

      const res = await attendanceApi.mobilePunch({
        action,
        verificationMethod: 'MOBILE_FINGERPRINT',
        webauthnAssertion: assertion,
        deviceInfo: navigator.userAgent.slice(0, 100),
        locationLat: geo.lat,
        locationLng: geo.lng,
      });

      setFeedback({ type: 'success', text: res.message || `Attendance ${action} marked via Phone Fingerprint!` });
      await loadAll();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCaptureCamera = async () => {
    if (!videoRef.current) return;
    setFeedback(null);
    const currentMode = cameraMode;

    try {
      const { faceDescriptor, faceSnapshot } = extractFaceDescriptorFromVideo(videoRef.current);
      stopCamera();

      if (currentMode === 'enroll') {
        setBusyMsg('Saving facial biometric profile...');
        await biometricsApi.enrollFace({
          faceDescriptor,
          faceSnapshot,
          deviceLabel: 'Employee Mobile Front Camera',
        });
        setFeedback({ type: 'success', text: 'Face Camera template enrolled! You can now mark daily attendance by selfie.' });
      } else {
        const action = currentMode === 'checkin' ? 'CHECK_IN' : 'CHECK_OUT';
        setBusyMsg('Verifying face against enrolled biometric profile...');
        const geo = await getGeoCoords();
        const res = await attendanceApi.mobilePunch({
          action,
          verificationMethod: 'MOBILE_FACE',
          faceDescriptor,
          deviceInfo: navigator.userAgent.slice(0, 100),
          locationLat: geo.lat,
          locationLng: geo.lng,
        });
        setFeedback({
          type: 'success',
          text: `${res.message}${res.verificationScore ? ` (Match: ${(res.verificationScore * 100).toFixed(0)}%)` : ''}`,
        });
      }
      await loadAll();
    } catch (err: any) {
      stopCamera();
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyMsg(null);
    }
  };

  const today = statusData?.today;
  const isCheckedIn = !!today?.checkInTime;
  const isCheckedOut = !!today?.checkOutTime;
  const nextAction: 'CHECK_IN' | 'CHECK_OUT' = isCheckedIn && !isCheckedOut ? 'CHECK_OUT' : 'CHECK_IN';

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Smartphone className="w-6 h-6 text-blue-600" />
            Mobile Biometric Attendance
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Mark daily attendance from your own phone using built-in Fingerprint or Front Camera — no external scanner needed.
          </p>
        </div>

        {isManagerOrAdmin && (
          <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl self-start">
            <button
              onClick={() => setActiveTab('my')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'my'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              My Mobile Punch
            </button>
            <button
              onClick={() => setActiveTab('team')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 cursor-pointer ${
                activeTab === 'team'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Team Logs ({teamLogs.length})
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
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

      {busyMsg && (
        <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs sm:text-sm text-blue-700 dark:text-blue-200 flex items-center gap-2.5">
          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          <span>{busyMsg}</span>
        </div>
      )}

      {/* Camera Capture Overlay */}
      {cameraMode !== 'none' && (
        <div className="bg-slate-900 rounded-3xl p-4 sm:p-6 text-white space-y-4 border border-slate-700 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Camera className="w-4 h-4 text-cyan-400" />
              <span>
                {cameraMode === 'enroll'
                  ? 'Enroll Front Camera Face Profile'
                  : cameraMode === 'checkin'
                  ? 'Face Check-In Verification'
                  : 'Face Check-Out Verification'}
              </span>
            </div>
            <button onClick={stopCamera} className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative mx-auto max-w-xs aspect-[4/3] rounded-2xl overflow-hidden bg-black border-2 border-cyan-500/60">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-36 h-44 rounded-full border-2 border-dashed border-cyan-400/70" />
            </div>
          </div>

          <div className="flex justify-center gap-3">
            <button
              onClick={handleCaptureCamera}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-600 hover:to-blue-700 text-white text-sm font-semibold shadow-md cursor-pointer"
            >
              {cameraMode === 'enroll' ? 'Capture & Save Face Profile' : 'Verify Face & Mark Attendance'}
            </button>
            <button
              onClick={stopCamera}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {activeTab === 'my' ? (
        <>
          {/* Today's Shift Status Card */}
          <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white rounded-3xl p-5 sm:p-6 shadow-lg space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
                <h2 className="text-xl font-bold mt-0.5">
                  {statusData?.employee
                    ? `${statusData.employee.firstName} ${statusData.employee.lastName}`
                    : user?.fullName || user?.username}
                </h2>
                <p className="text-xs text-slate-300">
                  {statusData?.employee?.employeeCode} • {statusData?.employee?.designation || user?.userType}
                </p>
              </div>
              <div
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  isCheckedOut
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : isCheckedIn
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                }`}
              >
                {isCheckedOut ? 'SHIFT COMPLETED' : isCheckedIn ? 'CHECKED IN' : 'NOT CHECKED IN'}
              </div>
            </div>

            {/* Today's Timings */}
            <div className="grid grid-cols-3 gap-2.5 bg-white/10 backdrop-blur-md rounded-2xl p-3.5 text-center">
              <div>
                <div className="text-[10px] uppercase text-slate-300">Check In</div>
                <div className="text-sm font-bold mt-0.5">
                  {today?.checkInTime ? new Date(today.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-300">Check Out</div>
                <div className="text-sm font-bold mt-0.5">
                  {today?.checkOutTime ? new Date(today.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-300">Work Hours</div>
                <div className="text-sm font-bold mt-0.5">
                  {today?.workHours ? `${today.workHours}h` : isCheckedIn ? 'Active' : '0h'}
                </div>
              </div>
            </div>

            {/* Primary Mobile Punch Buttons */}
            {!isCheckedOut ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => handleFingerprintPunch(nextAction)}
                  disabled={!!busyMsg || !bioStatus.fingerprintEnrolled}
                  className="flex items-center justify-center gap-3 p-4 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white font-semibold text-sm transition-all shadow-md cursor-pointer"
                >
                  <Fingerprint className="w-6 h-6 shrink-0" />
                  <div className="text-left">
                    <div className="flex items-center gap-1.5">
                      {nextAction === 'CHECK_IN' ? <LogIn className="w-3.5 h-3.5" /> : <LogOut className="w-3.5 h-3.5" />}
                      <span>{nextAction === 'CHECK_IN' ? 'Check In' : 'Check Out'} via Fingerprint</span>
                    </div>
                    <div className="text-[10px] text-blue-100 font-normal">
                      {bioStatus.fingerprintEnrolled ? 'Uses phone built-in biometric sensor' : 'Enroll phone fingerprint below first'}
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => openCamera(nextAction === 'CHECK_IN' ? 'checkin' : 'checkout')}
                  disabled={!!busyMsg || !bioStatus.faceEnrolled}
                  className="flex items-center justify-center gap-3 p-4 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white font-semibold text-sm transition-all shadow-md cursor-pointer"
                >
                  <Camera className="w-6 h-6 shrink-0" />
                  <div className="text-left">
                    <div className="flex items-center gap-1.5">
                      {nextAction === 'CHECK_IN' ? <LogIn className="w-3.5 h-3.5" /> : <LogOut className="w-3.5 h-3.5" />}
                      <span>{nextAction === 'CHECK_IN' ? 'Check In' : 'Check Out'} via Face Camera</span>
                    </div>
                    <div className="text-[10px] text-indigo-100 font-normal">
                      {bioStatus.faceEnrolled ? 'Uses phone front selfie camera' : 'Enroll face data below first'}
                    </div>
                  </div>
                </button>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 text-center text-xs font-semibold text-emerald-200">
                🎉 Your attendance for today is completed ({today.workHours} hrs via {today.verificationMethod}).
              </div>
            )}
          </div>

          {/* Device Biometric Enrollment Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  My Smartphone Biometric Setup
                </h3>
                <p className="text-xs text-slate-500">
                  Register your own phone&apos;s fingerprint or face selfie once to enable 1-tap daily attendance.
                </p>
              </div>
              {!sensorSupported && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-semibold">
                  Use HTTPS/Mobile for Fingerprint
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Fingerprint className={`w-5 h-5 ${bioStatus.fingerprintEnrolled ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">Phone Fingerprint / FaceID</div>
                    <div className="text-[11px] text-slate-500">
                      {bioStatus.fingerprintEnrolled ? 'Enrolled & Ready' : 'Not enrolled yet'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleEnrollFingerprint}
                  disabled={!!busyMsg}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white text-xs font-medium cursor-pointer"
                >
                  {bioStatus.fingerprintEnrolled ? 'Re-Enroll' : 'Enroll Now'}
                </button>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Camera className={`w-5 h-5 ${bioStatus.faceEnrolled ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">Front Camera Face Data</div>
                    <div className="text-[11px] text-slate-500">
                      {bioStatus.faceEnrolled ? 'Face Profile Active' : 'Not captured yet'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => openCamera('enroll')}
                  disabled={!!busyMsg}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                >
                  {bioStatus.faceEnrolled ? 'Update Face' : 'Capture Face'}
                </button>
              </div>
            </div>
          </div>

          {/* Personal Attendance History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-600" />
                My Recent Attendance Log
              </h3>
              <button onClick={loadAll} className="text-xs text-blue-600 hover:underline cursor-pointer">
                Refresh
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-5 py-3">Date</th>
                    <th className="px-5 py-3">Check In</th>
                    <th className="px-5 py-3">Check Out</th>
                    <th className="px-5 py-3">Method</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(statusData?.history || []).length > 0 ? (
                    statusData.history.map((h: any) => (
                      <tr key={h.id}>
                        <td className="px-5 py-3 font-medium">{new Date(h.date).toLocaleDateString()}</td>
                        <td className="px-5 py-3">{h.checkInTime ? new Date(h.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'}</td>
                        <td className="px-5 py-3">{h.checkOutTime ? new Date(h.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'}</td>
                        <td className="px-5 py-3 font-mono text-xs">{h.verificationMethod}</td>
                        <td className="px-5 py-3">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            {h.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                        {loading ? 'Loading attendance history...' : 'No attendance records yet. Enroll your phone sensor above and check in!'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Manager / Admin Team Attendance Tab */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Organization Team Mobile Attendance (Tenant Scoped)
            </h3>
            <button onClick={loadAll} className="text-xs text-blue-600 hover:underline cursor-pointer">
              Refresh
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Check In</th>
                  <th className="px-5 py-3">Verification</th>
                  <th className="px-5 py-3">Location</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {teamLogs.length > 0 ? (
                  teamLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-5 py-3 font-semibold">
                        {l.employee?.firstName} {l.employee?.lastName}
                      </td>
                      <td className="px-5 py-3">{new Date(l.date).toLocaleDateString()}</td>
                      <td className="px-5 py-3">{l.checkInTime ? new Date(l.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--'}</td>
                      <td className="px-5 py-3 font-mono text-xs">{l.verificationMethod}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {l.locationLat ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-blue-500" />
                            {Number(l.locationLat).toFixed(3)}, {Number(l.locationLng).toFixed(3)}
                          </span>
                        ) : (
                          'N/A'
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                          {l.status}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-400">
                      No team attendance logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
