import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BadgeCheck, Bike, Compass, FileUp, LogIn, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { deliveryApi } from '../../api/delivery.api';
import { useAuth } from '../../context/AuthContext';
import { SwayyslLogo } from '../../components/common/SwayyslLogo';
import { usePageMeta } from '../../utils/usePageMeta';
import type { DeliveryBoyItem, DeliveryVehicleConfig, DeliveryVehicleType } from '../../types/seller.types';

const DEFAULT_FLEET_CARDS: Array<{
  type: DeliveryVehicleType;
  name: string;
  maxWeightKg: number;
  img: string;
  desc: string;
}> = [
  {
    type: 'BICYCLE',
    name: 'Bicycle',
    maxWeightKg: 5,
    img: '/images/vehicles/two-wheeler.svg',
    desc: 'Nearby lightweight parcels',
  },
  {
    type: 'BIKE',
    name: 'Bike',
    maxWeightKg: 15,
    img: '/images/vehicles/two-wheeler.svg',
    desc: 'Small parcels & fast delivery',
  },
  {
    type: 'SCOOTER',
    name: 'Scooter',
    maxWeightKg: 28,
    img: '/images/vehicles/two-wheeler.svg',
    desc: 'Small and medium items',
  },
  {
    type: 'CAR',
    name: 'Car / Hatchback',
    maxWeightKg: 120,
    img: '/images/vehicles/three-wheeler.svg',
    desc: 'Electronics, boxes & fragile items',
  },
  {
    type: 'PICKUP',
    name: 'Pickup Loader',
    maxWeightKg: 650,
    img: '/images/vehicles/mini-pickup.svg',
    desc: 'Appliances, washers & bulky orders',
  },
  {
    type: 'E_RICKSHAW',
    name: 'E-Rickshaw',
    maxWeightKg: 140,
    img: '/images/vehicles/three-wheeler.svg',
    desc: 'Medium-sized appliances & parcels',
  },
  {
    type: 'MINI_TRUCK',
    name: 'Mini Truck',
    maxWeightKg: 900,
    img: '/images/vehicles/mini-pickup.svg',
    desc: 'Furniture and heavy products',
  },
  {
    type: 'TWO_WHEELER',
    name: 'Two-Wheeler (Legacy)',
    maxWeightKg: 15,
    img: '/images/vehicles/two-wheeler.svg',
    desc: 'Mobiles, parcels & small items',
  },
  {
    type: 'THREE_WHEELER',
    name: 'Three-Wheeler / Auto',
    maxWeightKg: 150,
    img: '/images/vehicles/three-wheeler.svg',
    desc: 'Electronics & medium appliances',
  },
  {
    type: 'MINI_PICKUP',
    name: 'Mini Pickup / Van',
    maxWeightKg: 750,
    img: '/images/vehicles/mini-pickup.svg',
    desc: 'Fridge, washer & home furniture',
  },
  {
    type: 'LARGE_TRANSPORT',
    name: 'Large Transport',
    maxWeightKg: 2500,
    img: '/images/vehicles/large-transport.svg',
    desc: 'Heavy beds, sofas & cargo',
  },
];

export function RiderRegisterPage() {
  usePageMeta({
    title: 'Delivery Partner Registration & Vehicle KYC · SWAYYSL',
    description: 'Register as a SWAYYSL delivery partner with your vehicle (Two-Wheeler, Auto, Mini Pickup or Cargo) and submit KYC.',
  });

  const { user, isAuthenticated, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const routeNotice = (location.state as { notice?: string } | null)?.notice || '';

  const [existingRider, setExistingRider] = useState<DeliveryBoyItem | null>(null);
  const [vehicles, setVehicles] = useState<DeliveryVehicleConfig[]>([]);

  // Unified account fields shown when user is NOT logged in
  const [fullName, setFullName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [password, setPassword] = useState('');

  // Location & Vehicle fields
  const [city, setCity] = useState(user?.location?.city || 'Indore');
  const [state, setState] = useState(user?.location?.state || 'Madhya Pradesh');
  const [pincode, setPincode] = useState(user?.location?.pincode || '452001');
  const [serviceZones, setServiceZones] = useState(user?.location?.city || 'Indore');
  const [vehicleType, setVehicleType] = useState<DeliveryVehicleType>('TWO_WHEELER');
  const [vehicleModel, setVehicleModel] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [maxWeightKg, setMaxWeightKg] = useState('15');
  const [documentType, setDocumentType] = useState<
    'DRIVING_LICENSE' | 'AADHAAR' | 'PAN' | 'VEHICLE_RC' | 'INSURANCE'
  >('DRIVING_LICENSE');
  const [documentNumber, setDocumentNumber] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [kycFile, setKycFile] = useState<File | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submittedApplication, setSubmittedApplication] = useState<DeliveryBoyItem | null>(null);
  const [statusCheckEmail, setStatusCheckEmail] = useState('');
  const [statusCheckResult, setStatusCheckResult] = useState<{
    status: 'NONE' | 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
    rejectionReason?: string;
    vehicleType?: string;
    registrationNumber?: string;
    city?: string;
  } | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const cfgRes = await deliveryApi.getVehiclesAndConfig().catch(() => null);
        if (!active) return;
        if (cfgRes?.data?.data?.vehicles) {
          setVehicles(cfgRes.data.data.vehicles);
        }
        if (isAuthenticated) {
          const profRes = await deliveryApi.getRiderProfile().catch(() => null);
          if (!active) return;
          const rider = profRes?.data?.data?.rider;
          if (rider) {
            setExistingRider(rider);
            setFullName(rider.fullName || user?.name || '');
            setPhone(rider.phone || user?.phone || '');
            setCity(rider.city || 'Indore');
            setState(rider.state || '');
            setPincode(rider.pincode || '');
            setServiceZones((rider.serviceZones || []).join(', ') || rider.city);
            setVehicleType(rider.vehicleType);
            setVehicleModel(rider.vehicleModel || '');
            setRegistrationNumber(rider.registrationNumber || '');
            setMaxWeightKg(String(rider.maxWeightKg || 15));
            if (rider.currentLocation?.lat && rider.currentLocation?.lng) {
              setLat(String(rider.currentLocation.lat));
              setLng(String(rider.currentLocation.lng));
            }
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [isAuthenticated, user]);

  useEffect(() => {
    if (user) {
      setFullName((prev) => prev || user.name || '');
      setEmail((prev) => prev || user.email || '');
      setPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  const handleVehicleChange = (nextType: DeliveryVehicleType) => {
    setVehicleType(nextType);
    const match = vehicles.find((v) => v.type === nextType) || DEFAULT_FLEET_CARDS.find((v) => v.type === nextType);
    if (match) {
      setMaxWeightKg(String(match.maxWeightKg));
    }
  };

  const captureGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setLat(pos.coords.latitude.toFixed(6));
      setLng(pos.coords.longitude.toFixed(6));
    });
  };

  const handleCheckPublicStatus = async (targetEmail?: string) => {
    const queryEmail = (targetEmail || statusCheckEmail || email).trim();
    if (!queryEmail) {
      setError('Enter the email you applied with to check Admin approval status.');
      return;
    }
    setError('');
    setCheckingStatus(true);
    try {
      const res = await deliveryApi.checkRiderApplicationStatus(queryEmail);
      const info = res.data.data;
      setStatusCheckResult(info);
      if (info.status === 'APPROVED') {
        setSuccess(
          'Admin approved your request! Your Delivery Partner login account is now registered — sign in to access your Rider Dashboard.'
        );
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not check application status.';
      setError(msg);
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!isAuthenticated) {
      if (!email.trim() || !password || password.length < 6) {
        setError('Please enter a valid email and a password of at least 6 characters.');
        return;
      }
      if (!fullName.trim() || fullName.trim().length < 2) {
        setError('Please enter your full legal name.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('fullName', fullName.trim());
      fd.append('phone', phone.trim());
      fd.append('city', city.trim());
      fd.append('state', state.trim());
      fd.append('pincode', pincode.trim());
      fd.append('serviceZones', serviceZones.trim() || city.trim());
      fd.append('vehicleType', vehicleType);
      fd.append('vehicleModel', vehicleModel.trim());
      fd.append('registrationNumber', registrationNumber.trim().toUpperCase());
      fd.append('maxWeightKg', maxWeightKg || '15');
      if (documentNumber.trim()) {
        fd.append('documentType', documentType);
        fd.append('documentNumber', documentNumber.trim());
      }
      if (lat) fd.append('lat', lat);
      if (lng) fd.append('lng', lng);
      if (kycFile) {
        fd.append('kycDocument', kycFile);
      }

      if (!isAuthenticated) {
        fd.append('email', email.trim());
        fd.append('password', password);
        const res = await deliveryApi.applyRiderPublic(fd);
        const appDoc = res.data.data.application;
        setSubmittedApplication(appDoc);
        setStatusCheckEmail(email.trim());
        setStatusCheckResult({
          status: appDoc.verificationStatus,
          rejectionReason: appDoc.rejectionReason,
          vehicleType: appDoc.vehicleType,
          registrationNumber: appDoc.registrationNumber,
          city: appDoc.city,
        });
        setPassword('');
        setSuccess(
          'Registration request sent to Admin! Your account is NOT created or active yet — once an Admin approves your vehicle & KYC, your Rider login will be registered automatically.'
        );
      } else {
        const res = await deliveryApi.registerRider(fd);
        const savedRider = res.data.data.rider;
        setExistingRider(savedRider);
        await refreshUser().catch(() => {});
        if (savedRider.verificationStatus === 'APPROVED') {
          setSuccess('Delivery partner profile verified! Redirecting to Rider Dashboard...');
          setTimeout(() => navigate('/rider'), 500);
        } else {
          setSuccess(
            'Application submitted cleanly! Status is PENDING Admin Approval — your Delivery Panel will unlock automatically once an Admin approves your vehicle & KYC.'
          );
        }
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not save rider registration.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] p-6">
        <div className="mx-auto max-w-4xl rounded-3xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
          Loading rider onboarding form...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F5] px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        {!isAuthenticated && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link to="/">
              <SwayyslLogo />
            </Link>
            <div className="flex items-center gap-4 text-xs font-bold">
              <Link to="/rider/login" className="inline-flex items-center gap-1.5 text-orange-600 hover:underline">
                <LogIn className="h-3.5 w-3.5" /> Rider Sign In
              </Link>
              <Link to="/" className="text-slate-600 hover:text-orange-600">
                Marketplace Home
              </Link>
            </div>
          </div>
        )}

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
                <Bike className="h-3.5 w-3.5" /> Delivery Partner Onboarding &amp; Vehicle KYC
              </p>
              <h1 className="mt-2 text-2xl font-extrabold text-slate-900">
                {isAuthenticated
                  ? 'Register or Update Your Delivery Vehicle'
                  : 'Apply for Delivery Partner Registration'}
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                Submit your vehicle and KYC request to Admin first. Your Rider login and Delivery Panel activate only after Admin approval.
              </p>
            </div>
            {existingRider?.verificationStatus === 'APPROVED' && (user?.roles || []).includes('RIDER') ? (
              <Link
                to="/rider"
                className="rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                Open Rider Dashboard -&gt;
              </Link>
            ) : isAuthenticated ? (
              <button
                type="button"
                onClick={async () => {
                  await refreshUser().catch(() => {});
                  const res = await deliveryApi.getRiderProfile().catch(() => null);
                  const latest = res?.data?.data?.rider;
                  if (latest) setExistingRider(latest);
                  if (latest?.verificationStatus === 'APPROVED') {
                    navigate('/rider');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-bold text-orange-700 hover:bg-orange-100"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Check Admin Approval Status
              </button>
            ) : (
              <Link
                to="/rider/login"
                className="rounded-full border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-bold text-orange-700 hover:bg-orange-100"
              >
                Already registered? Rider Sign In
              </Link>
            )}
          </div>

          {routeNotice && (
            <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900">
              {routeNotice}
            </div>
          )}

          {existingRider && (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-4 text-xs ${
                existingRider.verificationStatus === 'APPROVED'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : existingRider.verificationStatus === 'REJECTED' ||
                      existingRider.verificationStatus === 'SUSPENDED'
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {existingRider.verificationStatus === 'APPROVED' ? (
                  <BadgeCheck className="h-4 w-4" />
                ) : (
                  <ShieldAlert className="h-4 w-4" />
                )}
                <span>Verification Status: {existingRider.verificationStatus}</span>
              </div>
              {existingRider.rejectionReason && (
                <span>Reason: {existingRider.rejectionReason}</span>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">
            {success}{' '}
            {existingRider?.verificationStatus === 'APPROVED' && (user?.roles || []).includes('RIDER') && (
              <button type="button" onClick={() => navigate('/rider')} className="ml-2 underline font-bold">
                Go to Rider Dashboard
              </button>
            )}
            {!isAuthenticated && statusCheckResult?.status === 'APPROVED' && (
              <button type="button" onClick={() => navigate('/rider/login')} className="ml-2 underline font-bold">
                Sign In to Rider Panel -&gt;
              </button>
            )}
          </div>
        )}

        {!isAuthenticated && (
          <div className="rounded-3xl border border-orange-200 bg-orange-50/60 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  Already submitted your delivery registration request?
                </p>
                <p className="text-[11px] text-slate-600">
                  Check whether Admin has approved your request before signing in.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={statusCheckEmail}
                  onChange={(e) => setStatusCheckEmail(e.target.value)}
                  placeholder="Enter application email"
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={() => void handleCheckPublicStatus()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                  Check Status
                </button>
              </div>
            </div>

            {(submittedApplication || statusCheckResult) && (
              <div
                className={`rounded-2xl border p-3.5 text-xs ${
                  statusCheckResult?.status === 'APPROVED'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : statusCheckResult?.status === 'REJECTED' || statusCheckResult?.status === 'SUSPENDED'
                      ? 'border-red-300 bg-red-50 text-red-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold">
                    {statusCheckResult?.status === 'APPROVED' ? (
                      <BadgeCheck className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" />
                    )}
                    <span>
                      Admin Review Status: {statusCheckResult?.status || submittedApplication?.verificationStatus || 'PENDING'}
                    </span>
                    {(statusCheckResult?.vehicleType || submittedApplication?.vehicleType) && (
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px]">
                        {statusCheckResult?.vehicleType || submittedApplication?.vehicleType} ·{' '}
                        {statusCheckResult?.registrationNumber || submittedApplication?.registrationNumber}
                      </span>
                    )}
                  </div>
                  {statusCheckResult?.status === 'APPROVED' && (
                    <Link
                      to="/rider/login"
                      className="rounded-full bg-emerald-700 px-3.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                    >
                      Sign In Now -&gt;
                    </Link>
                  )}
                </div>
                {statusCheckResult?.status === 'NONE' && (
                  <p className="mt-1">No rider registration request found for that email yet.</p>
                )}
                {(statusCheckResult?.status === 'PENDING' || statusCheckResult?.status === 'UNDER_REVIEW') && (
                  <p className="mt-1">
                    Request queued for Admin review. Your account will be registered automatically upon Admin approval.
                  </p>
                )}
                {statusCheckResult?.rejectionReason && (
                  <p className="mt-1 font-semibold">Reason: {statusCheckResult.rejectionReason}</p>
                )}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
          {!isAuthenticated && (
            <div className="space-y-3 border-b border-slate-100 pb-5">
              <h2 className="text-sm font-bold text-slate-900">1. Account Credentials (Activated After Admin Approval)</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="rider@swayysl.in"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Password (min 6 chars)</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Full Legal Name</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ramesh Verma"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Visual Vehicle Selection */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              {isAuthenticated ? '1. Select Your Delivery Vehicle' : '2. Select Your Delivery Vehicle'}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {DEFAULT_FLEET_CARDS.map((card) => {
                const liveCfg = vehicles.find((v) => v.type === card.type);
                const selected = vehicleType === card.type;
                return (
                  <button
                    key={card.type}
                    type="button"
                    onClick={() => handleVehicleChange(card.type)}
                    className={`rounded-2xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-orange-600 bg-orange-50/70 ring-2 ring-orange-500/20'
                        : 'border-slate-200 hover:border-orange-300'
                    }`}
                  >
                    <img
                      src={liveCfg?.imageUrl || card.img}
                      alt={card.name}
                      className="h-16 w-full rounded-xl bg-white object-contain p-1"
                    />
                    <p className="mt-2 text-xs font-extrabold text-slate-900">
                      {liveCfg?.name || card.name}
                    </p>
                    <p className="text-[11px] text-slate-500">{card.desc}</p>
                    <p className="mt-1 text-[11px] font-bold text-orange-700">
                      Up to {liveCfg?.maxWeightKg || card.maxWeightKg} kg
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {isAuthenticated && (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Full Legal Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Mobile Number</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 9876543210"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Primary City</label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">State</label>
              <input
                value={state}
                onChange={(e) => setState(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">PIN Code</label>
              <input
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Service Zones (comma-separated cities)
              </label>
              <input
                value={serviceZones}
                onChange={(e) => setServiceZones(e.target.value)}
                placeholder="Indore, Bhopal"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Vehicle Model</label>
              <input
                value={vehicleModel}
                onChange={(e) => setVehicleModel(e.target.value)}
                placeholder="e.g. Honda Activa / Tata Ace"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Registration Plate #</label>
              <input
                required
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                placeholder="MP09AB1234"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-mono uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Max Payload Capacity (kg)</label>
              <input
                type="number"
                min={1}
                value={maxWeightKg}
                onChange={(e) => setMaxWeightKg(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
              />
            </div>
          </div>

          {/* Confidential KYC Upload & GPS */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Identity Document &amp; Base Coordinates</h2>
              <button
                type="button"
                onClick={captureGps}
                className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700"
              >
                <Compass className="h-3.5 w-3.5" /> Capture GPS
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Document Type</label>
                <select
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value as typeof documentType)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold"
                >
                  <option value="DRIVING_LICENSE">Driving License</option>
                  <option value="VEHICLE_RC">Vehicle RC</option>
                  <option value="AADHAAR">Aadhaar ID</option>
                  <option value="PAN">PAN Card</option>
                  <option value="INSURANCE">Vehicle Insurance</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Document Number</label>
                <input
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  placeholder="Only last 4 shown to Admin"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Current Latitude</label>
                <input
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="22.7196"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Current Longitude</label>
                <input
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="75.8577"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-orange-300 bg-orange-50/40 p-4 text-xs">
              <FileUp className="h-5 w-5 text-orange-600" />
              <div>
                <p className="font-bold text-slate-900">
                  {kycFile ? `Selected: ${kycFile.name}` : 'Upload Driving License / Vehicle RC (PDF, JPG, PNG)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Stored in private encrypted bucket — never exposed publicly.
                </p>
              </div>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setKycFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-full bg-orange-600 px-6 py-3 text-xs font-extrabold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" />
              {submitting
                ? 'Sending Request to Admin...'
                : isAuthenticated
                  ? 'Submit Rider Profile for Verification'
                  : 'Send Delivery Registration Request to Admin'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
