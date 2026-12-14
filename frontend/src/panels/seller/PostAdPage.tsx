import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCircle2,
  Crop,
  ImagePlus,
  MapPin,
  MoveLeft,
  MoveRight,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { compressImageFile } from '../../utils/imageCompressor';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { ImageCropRotateModal } from '../../components/seller/ImageCropRotateModal';
import { WizardSkeleton } from '../../components/common/SkeletonLoader';
import type {
  CategoryItem,
  ListingCondition,
  ListingImage,
  ListingTemplateItem,
} from '../../types/seller.types';

const STEPS = [
  'Select Category',
  'Product Info',
  'Pricing & Stock',
  'Images & Media',
  'Location',
  'Preview & Publish',
];

const CONDITIONS: ListingCondition[] = ['New', 'Like New', 'Good', 'Fair'];

export function PostAdPage() {
  const { id: editId } = useParams();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [templates, setTemplates] = useState<ListingTemplateItem[]>([]);
  const [branches, setBranches] = useState<string[]>(['Main Store']);
  const [loadingInit, setLoadingInit] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Auto-draft state
  const [draftId, setDraftId] = useState<string | null>(editId || null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string>('');
  const [autoSaving, setAutoSaving] = useState(false);
  const hasInteractedRef = useRef(false);

  // Core Form state
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [description, setDescription] = useState('');
  const [condition, setCondition] = useState<ListingCondition>('Like New');
  const [ageOfProduct, setAgeOfProduct] = useState('');
  const [warrantyAvailable, setWarrantyAvailable] = useState(false);
  const [specifications, setSpecifications] = useState<Record<string, string>>({});

  // Pricing, Inventory & Scheduling
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [priceType, setPriceType] = useState<'Fixed' | 'Negotiable'>('Negotiable');
  const [checkoutEnabled, setCheckoutEnabled] = useState(true);
  const [shippingWeightKg, setShippingWeightKg] = useState('');
  const [dimLengthCm, setDimLengthCm] = useState('');
  const [dimWidthCm, setDimWidthCm] = useState('');
  const [dimHeightCm, setDimHeightCm] = useState('');
  const [supportedDeliveryMethods, setSupportedDeliveryMethods] = useState<
    Array<'SWAYYSL_DELIVERY' | 'SELLER_DELIVERY' | 'SELF_PICKUP' | 'MUTUAL_ARRANGEMENT'>
  >(['SWAYYSL_DELIVERY', 'SELLER_DELIVERY', 'SELF_PICKUP', 'MUTUAL_ARRANGEMENT']);
  const [sku, setSku] = useState('');
  const [inventoryQuantity, setInventoryQuantity] = useState('1');
  const [lowInventoryThreshold, setLowInventoryThreshold] = useState('1');
  const [branchName, setBranchName] = useState('Main Store');
  const [scheduledPublishAt, setScheduledPublishAt] = useState('');

  // SEO & Tags
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');

  // Media + Crop/Drag
  const [images, setImages] = useState<ListingImage[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [cropIndex, setCropIndex] = useState<number | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  // Location
  const [stateName, setStateName] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  // Save as Template modal
  const [showTplModal, setShowTplModal] = useState(false);
  const [tplName, setTplName] = useState('');

  useEffect(() => {
    async function loadInit() {
      try {
        const [catRes, profRes, tplRes, storeRes] = await Promise.all([
          sellerApi.getCategories(),
          sellerApi.getProfile().catch(() => null),
          sellerApi.getListingTemplates().catch(() => null),
          sellerApi.getMyStoreSettings().catch(() => null),
        ]);
        const cats = catRes.data.data.categories || [];
        setCategories(cats);
        if (tplRes?.data?.data?.templates) {
          setTemplates(tplRes.data.data.templates);
        }
        const storeBranches = storeRes?.data?.data?.store?.branches?.map((b) => b.branchName) || [];
        if (storeBranches.length) {
          setBranches(Array.from(new Set(['Main Store', ...storeBranches])));
        }

        if (editId) {
          const listingRes = await sellerApi.getListingById(editId);
          const l = listingRes.data.data.listing;
          setDraftId(l._id);
          setCategory(l.category);
          setSubcategory(l.subcategory || '');
          setTitle(l.title);
          setBrand(l.brand || '');
          setModel(l.model || '');
          setDescription(l.description);
          setCondition(l.condition);
          setAgeOfProduct(l.ageOfProduct || '');
          setWarrantyAvailable(Boolean(l.warrantyAvailable));
          const specsObj: Record<string, string> = {};
          Object.entries(l.specifications || {}).forEach(([k, v]) => {
            specsObj[k] = String(v);
          });
          setSpecifications(specsObj);
          setPrice(String(l.price));
          setOriginalPrice(l.originalPrice ? String(l.originalPrice) : '');
          setPriceType(l.priceType || (l.negotiable ? 'Negotiable' : 'Fixed'));
          setCheckoutEnabled(l.checkoutEnabled ?? true);
          const extra = l as typeof l & {
            shippingWeightKg?: number | null;
            dimensions?: { lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null };
            supportedDeliveryMethods?: Array<'SWAYYSL_DELIVERY' | 'SELLER_DELIVERY' | 'SELF_PICKUP' | 'MUTUAL_ARRANGEMENT'>;
          };
          setShippingWeightKg(extra.shippingWeightKg ? String(extra.shippingWeightKg) : '');
          setDimLengthCm(extra.dimensions?.lengthCm ? String(extra.dimensions.lengthCm) : '');
          setDimWidthCm(extra.dimensions?.widthCm ? String(extra.dimensions.widthCm) : '');
          setDimHeightCm(extra.dimensions?.heightCm ? String(extra.dimensions.heightCm) : '');
          if (Array.isArray(extra.supportedDeliveryMethods) && extra.supportedDeliveryMethods.length > 0) {
            setSupportedDeliveryMethods(extra.supportedDeliveryMethods);
          }
          setSku(l.sku || '');
          setInventoryQuantity(String(l.inventoryQuantity ?? 1));
          setLowInventoryThreshold(String(l.lowInventoryThreshold ?? 1));
          setBranchName(l.branchName || 'Main Store');
          if (l.scheduledPublishAt) {
            setScheduledPublishAt(new Date(l.scheduledPublishAt).toISOString().slice(0, 16));
          }
          setSeoTitle(l.seoTitle || '');
          setSeoDescription(l.seoDescription || '');
          setTagsInput((l.tags || []).join(', '));
          setImages(l.images || []);
          setVideoUrl(l.videoUrl || '');
          setStateName(l.location?.state || '');
          setCity(l.location?.city || '');
          setArea(l.location?.area || '');
          setPincode(l.location?.pincode || '');
          if (l.location?.lat) setLat(String(l.location.lat));
          if (l.location?.lng) setLng(String(l.location.lng));
        } else if (profRes?.data?.data?.seller) {
          const s = profRes.data.data.seller;
          if (s.state) setStateName(s.state);
          if (s.city) setCity(s.city);
          if (s.pincode) setPincode(s.pincode);
        }
      } catch {
        setError('Failed to load categories or listing details.');
      } finally {
        setLoadingInit(false);
      }
    }
    loadInit();
  }, [editId]);

  const tagsArray = useMemo(
    () =>
      tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsInput]
  );

  // Live Quality Score, Completeness % & SEO Suggestions
  const liveQuality = useMemo(() => {
    const suggestions: string[] = [];
    let checks = 0;
    if (title.trim().length >= 12) checks += 1;
    else suggestions.push('Use a descriptive 12+ character title with brand & key spec.');
    if (description.trim().length >= 60) checks += 1;
    else suggestions.push('Write at least 60 characters covering condition & included accessories.');
    if (images.length >= 3) checks += 1;
    else suggestions.push('Upload at least 3 clear photos from multiple angles.');
    if (brand.trim()) checks += 1;
    else suggestions.push('Add brand name.');
    if (model.trim()) checks += 1;
    else suggestions.push('Include exact model.');
    if (Number(price) > 0) checks += 1;
    else suggestions.push('Set selling price.');
    if (city.trim() && /^[0-9]{6}$/.test(pincode.trim())) checks += 1;
    else suggestions.push('Verify city and 6-digit PIN code.');
    if (Object.values(specifications).some((v) => v.trim() !== '')) checks += 1;
    else suggestions.push('Complete category specifications.');
    if (seoTitle.trim() || tagsArray.length >= 2) checks += 1;
    else suggestions.push('Add SEO title or 2+ search tags.');
    if (sku.trim() || ageOfProduct.trim()) checks += 1;
    else suggestions.push('Add SKU or product age.');
    return {
      completenessPercent: Math.round((checks / 10) * 100),
      suggestions,
    };
  }, [title, description, images.length, brand, model, price, city, pincode, specifications, seoTitle, tagsArray.length, sku, ageOfProduct]);

  // Automatic Draft Saving (debounced)
  useEffect(() => {
    if (loadingInit || editId || !hasInteractedRef.current) return;
    if (title.trim().length < 3) return;

    const timer = setTimeout(async () => {
      setAutoSaving(true);
      try {
        const res = await sellerApi.saveAutoDraft(draftId, {
          title: title.trim(),
          brand: brand.trim(),
          model: model.trim(),
          category: category || 'Electronics',
          subcategory,
          description: description.trim() || 'Draft saved automatically while composing.',
          condition,
          price: Number(price) || 0,
          sku: sku.trim(),
          inventoryQuantity: Number(inventoryQuantity) || 1,
          branchName,
          images,
          seoTitle: seoTitle.trim(),
          seoDescription: seoDescription.trim(),
          tags: tagsArray,
          specifications,
          location: { state: stateName, city, area, pincode },
        });
        setDraftId(res.data.data.listing._id);
        setLastAutoSavedAt(new Date().toLocaleTimeString());
      } catch {
        // Silent background auto-save
      } finally {
        setAutoSaving(false);
      }
    }, 3500);

    return () => clearTimeout(timer);
  }, [
    loadingInit,
    editId,
    draftId,
    title,
    brand,
    model,
    category,
    subcategory,
    description,
    condition,
    price,
    sku,
    inventoryQuantity,
    branchName,
    images,
    seoTitle,
    seoDescription,
    tagsArray,
    specifications,
    stateName,
    city,
    area,
    pincode,
  ]);

  const activeCategory = useMemo(
    () => categories.find((c) => c.name === category) || null,
    [categories, category]
  );

  const applyTemplate = (tpl: ListingTemplateItem) => {
    hasInteractedRef.current = true;
    setCategory(tpl.category);
    setSubcategory(tpl.subcategory || '');
    if (tpl.brand) setBrand(tpl.brand);
    if (tpl.condition) setCondition(tpl.condition);
    if (tpl.priceType) setPriceType(tpl.priceType);
    if (tpl.descriptionTemplate) setDescription(tpl.descriptionTemplate);
    if (tpl.location?.state) setStateName(tpl.location.state);
    if (tpl.location?.city) setCity(tpl.location.city);
    if (tpl.location?.area) setArea(tpl.location.area);
    if (tpl.location?.pincode) setPincode(tpl.location.pincode);
    if (tpl.specifications) setSpecifications(tpl.specifications);
    if (tpl.tags?.length) setTagsInput(tpl.tags.join(', '));
    setSuccessMsg(`Loaded template "${tpl.name}".`);
    setTimeout(() => setSuccessMsg(''), 2500);
  };

  const handleSaveTemplate = async () => {
    if (!tplName.trim() || !category) return;
    const res = await sellerApi.createListingTemplate({
      name: tplName.trim(),
      category,
      subcategory,
      brand,
      condition,
      priceType,
      descriptionTemplate: description,
      location: { state: stateName, city, area, pincode },
      specifications,
      tags: tagsArray,
    });
    setTemplates((prev) => [res.data.data.template, ...prev]);
    setTplName('');
    setShowTplModal(false);
    setSuccessMsg('Listing template saved for reuse!');
    setTimeout(() => setSuccessMsg(''), 2500);
  };

  const validateStep = (targetStep: number): string | null => {
    if (targetStep === 0 && !category) {
      return 'Please select a product category.';
    }
    if (targetStep === 1) {
      if (title.trim().length < 3) return 'Product title must be at least 3 characters.';
      if (description.trim().length < 10) return 'Description must be at least 10 characters.';
    }
    if (targetStep === 2) {
      const p = Number(price);
      if (!price || Number.isNaN(p) || p < 0) return 'Enter a valid selling price.';
    }
    if (targetStep === 4) {
      if (!stateName.trim() || !city.trim()) return 'State and City are required.';
      if (!/^[0-9]{6}$/.test(pincode.trim())) return 'Enter a valid 6-digit PIN code.';
    }
    return null;
  };

  const handleNext = () => {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (!selected.length) return;
    if (images.length + selected.length > 10) {
      setError('You can upload a maximum of 10 images per listing.');
      return;
    }

    hasInteractedRef.current = true;
    setError('');
    setUploadingMedia(true);
    try {
      const compressedFiles = await Promise.all(selected.map((file) => compressImageFile(file)));
      const res = await sellerApi.uploadListingImages(compressedFiles);
      const uploaded = res.data.data.files || [];

      setImages((prev) => {
        const merged = [
          ...prev,
          ...uploaded.map((f, idx) => ({
            url: f.url,
            filename: f.filename,
            isCover: prev.length === 0 && idx === 0,
            order: prev.length + idx,
          })),
        ];
        return merged.map((img, i) => ({ ...img, order: i }));
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
            'Failed to upload images';
      setError(msg);
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleSaveCroppedImage = async (file: File) => {
    if (cropIndex === null) return;
    const res = await sellerApi.uploadListingImages([file]);
    const saved = res.data.data.files?.[0];
    if (!saved) return;
    setImages((prev) =>
      prev.map((img, i) =>
        i === cropIndex ? { ...img, url: saved.url, filename: saved.filename } : img
      )
    );
  };

  const handleVideoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError('Product video must be 25 MB or smaller.');
      return;
    }
    setError('');
    setUploadingMedia(true);
    try {
      const res = await sellerApi.uploadListingVideo(file);
      setVideoUrl(res.data.data.url);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Video upload failed.';
      setError(msg);
    } finally {
      setUploadingMedia(false);
    }
  };

  const moveImage = (idx: number, target: number) => {
    if (target < 0 || target >= images.length || idx === target) return;
    const copy = [...images];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setImages(copy.map((img, i) => ({ ...img, order: i })));
  };

  const setCoverImage = (idx: number) => {
    setImages((prev) => prev.map((img, i) => ({ ...img, isCover: i === idx })));
  };

  const removeImage = (idx: number) => {
    setImages((prev) => {
      const filtered = prev.filter((_, i) => i !== idx);
      if (filtered.length > 0 && !filtered.some((i) => i.isCover)) {
        filtered[0] = { ...filtered[0], isCover: true };
      }
      return filtered.map((img, i) => ({ ...img, order: i }));
    });
  };

  const handleSubmitListing = async (action: 'DRAFT' | 'PUBLISH' | 'SCHEDULE') => {
    for (const s of [0, 1, 2, 4]) {
      const err = validateStep(s);
      if (err) {
        setStep(s);
        setError(err);
        return;
      }
    }
    if (action === 'SCHEDULE' && (!scheduledPublishAt || new Date(scheduledPublishAt) <= new Date())) {
      setError('Please pick a future date & time for scheduled publishing.');
      return;
    }

    setError('');
    setSubmitting(true);
    const payload = {
      title: title.trim(),
      brand: brand.trim(),
      model: model.trim(),
      category,
      subcategory,
      description: description.trim(),
      condition,
      ageOfProduct: ageOfProduct.trim(),
      warrantyAvailable,
      price: Number(price),
      originalPrice: originalPrice ? Number(originalPrice) : null,
      negotiable: priceType === 'Negotiable',
      priceType,
      checkoutEnabled,
      ...(shippingWeightKg ? { shippingWeightKg: Number(shippingWeightKg) } : {}),
      ...(dimLengthCm || dimWidthCm || dimHeightCm
        ? {
            dimensions: {
              lengthCm: dimLengthCm ? Number(dimLengthCm) : undefined,
              widthCm: dimWidthCm ? Number(dimWidthCm) : undefined,
              heightCm: dimHeightCm ? Number(dimHeightCm) : undefined,
            },
          }
        : {}),
      supportedDeliveryMethods:
        supportedDeliveryMethods.length > 0 ? supportedDeliveryMethods : ['SWAYYSL_DELIVERY'],
      sku: sku.trim(),
      inventoryQuantity: Math.max(0, Number(inventoryQuantity) || 1),
      lowInventoryThreshold: Math.max(0, Number(lowInventoryThreshold) || 1),
      branchName: branchName.trim() || 'Main Store',
      scheduledPublishAt: scheduledPublishAt ? new Date(scheduledPublishAt).toISOString() : null,
      seoTitle: seoTitle.trim(),
      seoDescription: seoDescription.trim(),
      tags: tagsArray,
      images,
      videoUrl: videoUrl.trim(),
      location: {
        state: stateName.trim(),
        city: city.trim(),
        area: area.trim(),
        pincode: pincode.trim(),
        lat: lat ? Number(lat) : null,
        lng: lng ? Number(lng) : null,
      },
      specifications,
      action,
    };

    try {
      const targetId = editId || draftId;
      if (targetId) {
        await sellerApi.updateListing(targetId, payload);
        setSuccessMsg(
          action === 'SCHEDULE'
            ? 'Listing scheduled for automatic future publish!'
            : 'Listing updated & version snapshot saved!'
        );
      } else {
        await sellerApi.createListing(payload);
        setSuccessMsg(
          action === 'DRAFT'
            ? 'Listing saved as Draft.'
            : action === 'SCHEDULE'
              ? 'Listing scheduled successfully!'
              : 'Listing submitted for moderation approval!'
        );
      }
      setTimeout(() => navigate('/seller/listings'), 900);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not save listing.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) {
    return <WizardSkeleton theme="seller" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">
            {editId ? 'Edit Product Listing' : 'Post New Ad'}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>Complete the 6 steps to publish, save draft, or schedule your listing.</span>
            {autoSaving && <span className="font-semibold text-orange-600">Auto-saving draft...</span>}
            {!autoSaving && lastAutoSavedAt && (
              <span className="font-semibold text-emerald-700">
                Draft auto-saved at {lastAutoSavedAt}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {templates.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => {
                const found = templates.find((t) => t._id === e.target.value);
                if (found) applyTemplate(found);
              }}
              className="seller-input rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <option value="">Load Saved Template...</option>
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name} ({t.category})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowTplModal(true)}
            disabled={!category}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-orange-600" />
            <span>Save Template</span>
          </button>
          <span className="rounded-full bg-orange-50 px-3.5 py-1.5 text-xs font-bold text-orange-700">
            Step {step + 1} of {STEPS.length}
          </span>
        </div>
      </div>

      {/* Live Quality Score & Completeness Meter */}
      <div className="seller-card grid gap-4 p-4 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-4">
          <div className="flex items-center justify-between text-xs font-bold text-gray-800">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-orange-500" /> Listing Completeness & Quality
            </span>
            <span className="text-orange-600">{liveQuality.completenessPercent}%</span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all ${
                liveQuality.completenessPercent >= 80
                  ? 'bg-emerald-500'
                  : liveQuality.completenessPercent >= 50
                    ? 'bg-orange-500'
                    : 'bg-amber-400'
              }`}
              style={{ width: `${liveQuality.completenessPercent}%` }}
            />
          </div>
        </div>
        <div className="text-xs text-slate-600 lg:col-span-8">
          {liveQuality.suggestions.length === 0 ? (
            <span className="font-semibold text-emerald-700">
              All SEO & quality checks look strong! Ready for high buyer conversion.
            </span>
          ) : (
            <span>
              <strong>Next SEO / Quality Tip:</strong> {liveQuality.suggestions.slice(0, 2).join(' · ')}
            </span>
          )}
        </div>
      </div>

      {/* Stepper Indicator */}
      <div className="seller-card p-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {STEPS.map((label, idx) => {
            const active = idx === step;
            const completed = idx < step;
            return (
              <button
                key={label}
                type="button"
                onClick={() => idx <= step && setStep(idx)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                  active
                    ? 'border-orange-500 bg-orange-50 text-orange-700'
                    : completed
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-400'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    active
                      ? 'bg-orange-500 text-white'
                      : completed
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {completed ? <Check className="h-3 w-3" /> : idx + 1}
                </span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div
        className="seller-card p-6 sm:p-8"
        onChange={() => {
          hasInteractedRef.current = true;
        }}
      >
        {/* Step 1: Select Category */}
        {step === 0 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Select Category</h3>
              <p className="text-xs text-slate-500">
                Choose the category that best describes your listing.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((cat) => {
                const selected = category === cat.name;
                return (
                  <button
                    key={cat._id}
                    type="button"
                    onClick={() => {
                      hasInteractedRef.current = true;
                      setCategory(cat.name);
                      setSubcategory(cat.subcategories?.[0] || '');
                      setSpecifications({});
                      setError('');
                    }}
                    className={`rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-200'
                        : 'border-slate-200 bg-white hover:border-orange-300'
                    }`}
                  >
                    <p className="text-sm font-bold text-gray-900">{cat.name}</p>
                    <p className="mt-1 text-xs text-slate-500">{cat.description}</p>
                  </button>
                );
              })}
            </div>

            {activeCategory?.policyNote && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
                <strong>Platform Policy Notice:</strong> {activeCategory.policyNote}
              </div>
            )}
          </div>
        )}

        {/* Step 2: Product Information & SEO */}
        {step === 1 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Product Information &amp; SEO</h3>
              <p className="text-xs text-slate-500">
                Provide clear specifications, condition, and search tags.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-sm font-semibold text-gray-800">Product Title *</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Apple iPhone 14 128GB Starlight Like New"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Brand</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Apple, Hyundai, IKEA..."
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Model</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Model name or series"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Subcategory</label>
                <select
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                >
                  {(activeCategory?.subcategories || []).map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Condition *</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as ListingCondition)}
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                >
                  {CONDITIONS.map((cond) => (
                    <option key={cond} value={cond}>
                      {cond}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Age of Product</label>
                <input
                  type="text"
                  value={ageOfProduct}
                  onChange={(e) => setAgeOfProduct(e.target.value)}
                  placeholder="e.g. 6 months, 2 years"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex items-end pb-1">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-gray-800">
                  <input
                    type="checkbox"
                    checked={warrantyAvailable}
                    onChange={(e) => setWarrantyAvailable(e.target.checked)}
                    className="h-4 w-4 accent-orange-600"
                  />
                  <span>Warranty Available</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-semibold text-gray-800">
                  Product Description *
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe condition, included accessories, service history, and pickup details..."
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700">
                  SEO Title (optional)
                </label>
                <input
                  type="text"
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  placeholder="Custom search headline"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700">
                  Search Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="iphone 14, unlocked, original box"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2 text-xs"
                />
              </div>
            </div>

            {activeCategory?.specFields?.length ? (
              <div className="rounded-2xl border border-orange-200/80 bg-orange-50/40 p-5">
                <h4 className="text-sm font-bold text-gray-900">
                  {activeCategory.name} Specifications
                </h4>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  {activeCategory.specFields.map((field) => (
                    <div key={field.key}>
                      <label className="block text-xs font-semibold text-gray-700">
                        {field.label}
                      </label>
                      {field.type === 'select' ? (
                        <select
                          value={specifications[field.key] || ''}
                          onChange={(e) =>
                            setSpecifications((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                        >
                          <option value="">Select {field.label}</option>
                          {(field.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          value={specifications[field.key] || ''}
                          onChange={(e) =>
                            setSpecifications((prev) => ({ ...prev, [field.key]: e.target.value }))
                          }
                          placeholder={field.placeholder || ''}
                          className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Step 3: Pricing, SKU, Inventory & Scheduling */}
        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Pricing, SKU &amp; Inventory</h3>
              <p className="text-xs text-slate-500">
                Configure asking price, SKU tracking, available units, and branch allocation.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Selling Price (₹) *
                </label>
                <input
                  type="number"
                  min={0}
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="15000"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Original Price (₹, optional)
                </label>
                <input
                  type="number"
                  min={0}
                  value={originalPrice}
                  onChange={(e) => setOriginalPrice(e.target.value)}
                  placeholder="28000"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Price Type</label>
                <div className="mt-1.5 grid grid-cols-2 gap-3">
                  {(['Fixed', 'Negotiable'] as const).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => setPriceType(pt)}
                      className={`rounded-xl border py-2.5 text-sm font-semibold ${
                        priceType === pt
                          ? 'border-orange-500 bg-orange-50 text-orange-700'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {pt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-end">
                <label className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                  <input
                    type="checkbox"
                    checked={checkoutEnabled}
                    onChange={(e) => setCheckoutEnabled(e.target.checked)}
                    className="h-4 w-4 accent-orange-600"
                  />
                  <div>
                    <p className="font-semibold text-gray-900">Enable Platform Checkout</p>
                    <p className="text-xs text-slate-500">
                      Allow buyers to place online orders directly.
                    </p>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Product SKU</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="e.g. SWY-IPH14-128"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">Store Branch</label>
                <select
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                >
                  {branches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 rounded-2xl border border-orange-200 bg-orange-50/40 p-4 space-y-3">
                <p className="text-sm font-bold text-gray-900">
                  Delivery &amp; Logistics Eligibility (Vehicle Selection)
                </p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700">Weight (kg)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={shippingWeightKg}
                      onChange={(e) => setShippingWeightKg(e.target.value)}
                      placeholder="Auto by category"
                      className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700">Length (cm)</label>
                    <input
                      type="number"
                      min="0"
                      value={dimLengthCm}
                      onChange={(e) => setDimLengthCm(e.target.value)}
                      placeholder="e.g. 45"
                      className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700">Width (cm)</label>
                    <input
                      type="number"
                      min="0"
                      value={dimWidthCm}
                      onChange={(e) => setDimWidthCm(e.target.value)}
                      placeholder="e.g. 30"
                      className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700">Height (cm)</label>
                    <input
                      type="number"
                      min="0"
                      value={dimHeightCm}
                      onChange={(e) => setDimHeightCm(e.target.value)}
                      placeholder="e.g. 25"
                      className="seller-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {(
                    [
                      ['SWAYYSL_DELIVERY', 'SWAYYSL Delivery'],
                      ['SELLER_DELIVERY', 'Seller Delivery'],
                      ['SELF_PICKUP', 'Self Pickup'],
                      ['MUTUAL_ARRANGEMENT', 'Mutual Arrangement'],
                    ] as const
                  ).map(([key, label]) => {
                    const checked = supportedDeliveryMethods.includes(key);
                    return (
                      <label
                        key={key}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                          checked
                            ? 'border-orange-500 bg-orange-100 text-orange-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSupportedDeliveryMethods((prev) =>
                              prev.includes(key)
                                ? prev.length > 1
                                  ? prev.filter((item) => item !== key)
                                  : prev
                                : [...prev, key]
                            )
                          }
                          className="accent-orange-600"
                        />
                        {label}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Inventory Quantity
                </label>
                <input
                  type="number"
                  min={0}
                  value={inventoryQuantity}
                  onChange={(e) => setInventoryQuantity(e.target.value)}
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Low Stock Alert Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  value={lowInventoryThreshold}
                  onChange={(e) => setLowInventoryThreshold(e.target.value)}
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Images & Media with Crop/Rotate + Drag-and-Drop */}
        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Images &amp; Media</h3>
              <p className="text-xs text-slate-500">
                Upload up to 10 compressed photos. Drag &amp; drop to reorder, crop/rotate, or set
                cover image.
              </p>
            </div>

            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <ImagePlus className="mx-auto h-9 w-9 text-orange-500" />
              <p className="mt-2 text-sm font-semibold text-gray-900">
                Upload Product Photos ({images.length}/10)
              </p>
              <p className="text-xs text-slate-500">JPG, PNG, or WebP. Auto-compressed on upload.</p>
              <label className="seller-btn-primary mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold">
                <Upload className="h-4 w-4" />
                <span>{uploadingMedia ? 'Compressing & Uploading...' : 'Select Photos'}</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageSelect}
                  disabled={uploadingMedia || images.length >= 10}
                  className="hidden"
                />
              </label>
            </div>

            {images.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                {images.map((img, idx) => (
                  <div
                    key={`${img.url}-${idx}`}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null) {
                        moveImage(dragIdx, idx);
                        setDragIdx(null);
                      }
                    }}
                    className={`cursor-move overflow-hidden rounded-2xl border bg-white p-2 ${
                      img.isCover
                        ? 'border-orange-500 ring-2 ring-orange-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
                      <img
                        src={resolveMediaUrl(img.url)}
                        alt={`Upload ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      {img.isCover && (
                        <span className="absolute top-2 left-2 rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white">
                          Cover
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setCropIndex(idx)}
                        title="Crop & Rotate"
                        className="absolute right-2 bottom-2 rounded-lg bg-white/90 p-1.5 text-gray-800 shadow-xs hover:bg-white"
                      >
                        <Crop className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => moveImage(idx, idx - 1)}
                        disabled={idx === 0}
                        title="Move left"
                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <MoveLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCoverImage(idx)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                          img.isCover
                            ? 'bg-orange-100 text-orange-700'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <Star className="inline h-3 w-3" /> Cover
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImage(idx, idx + 1)}
                        disabled={idx === images.length - 1}
                        title="Move right"
                        className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      >
                        <MoveRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeImage(idx)}
                        title="Remove image"
                        className="rounded-lg p-1 text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Video className="h-5 w-5 text-orange-500" />
                  <div>
                    <p className="text-sm font-bold text-gray-900">Optional Product Video</p>
                    <p className="text-xs text-slate-500">MP4 or WebM clip up to 25 MB.</p>
                  </div>
                </div>
                <label className="seller-btn-secondary cursor-pointer rounded-xl px-3.5 py-2 text-xs font-semibold">
                  Upload Video
                  <input
                    type="file"
                    accept="video/mp4,video/webm"
                    onChange={handleVideoSelect}
                    className="hidden"
                  />
                </label>
              </div>
              <input
                type="text"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="Video URL (populated automatically on upload)"
                className="seller-input mt-3 w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
          </div>
        )}

        {/* Step 5: Location */}
        {step === 4 && (
          <div className="space-y-5">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Listing Location</h3>
              <p className="text-xs text-slate-500">
                Help local buyers discover your listing nearby.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold text-gray-800">State *</label>
                <input
                  type="text"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="Madhya Pradesh"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">City *</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Indore"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Area / Locality
                </label>
                <input
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Vijay Nagar"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">PIN Code *</label>
                <input
                  type="text"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                  placeholder="452010"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Latitude (optional)
                </label>
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="22.7196"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-800">
                  Longitude (optional)
                </label>
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="75.8577"
                  className="seller-input mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 6: Preview, Schedule & Publish */}
        {step === 5 && (
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-bold text-gray-900">
                Preview, Schedule &amp; Publish
              </h3>
              <p className="text-xs text-slate-500">
                Review quality checks, schedule a future launch time, or publish immediately.
              </p>
            </div>

            <div className="grid gap-6 rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  {images.length > 0 ? (
                    <img
                      src={resolveMediaUrl((images.find((i) => i.isCover) || images[0]).url)}
                      alt={title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      No cover image uploaded
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-orange-100 px-3 py-0.5 text-xs font-bold text-orange-700">
                    {category}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-xs font-semibold text-slate-700">
                    {condition}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-xs font-semibold text-slate-700">
                    Qty: {inventoryQuantity} · {branchName}
                  </span>
                  {sku && (
                    <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-xs font-semibold text-slate-700">
                      SKU: {sku}
                    </span>
                  )}
                </div>

                <h4 className="text-2xl font-bold text-gray-900">{title}</h4>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-orange-600">
                    ₹{Number(price || 0).toLocaleString('en-IN')}
                  </span>
                  {originalPrice && (
                    <span className="text-sm text-slate-400 line-through">
                      ₹{Number(originalPrice).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>

                <p className="text-sm leading-relaxed text-slate-600">{description}</p>

                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <MapPin className="h-4 w-4 text-orange-500" />
                  <span>{[area, city, stateName, pincode].filter(Boolean).join(', ')}</span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4">
              <label className="flex items-center gap-2 text-xs font-bold text-gray-800">
                <CalendarClock className="h-4 w-4 text-orange-500" />
                <span>Optional Scheduled Publish Date &amp; Time (Backend Job Queue)</span>
              </label>
              <input
                type="datetime-local"
                value={scheduledPublishAt}
                onChange={(e) => setScheduledPublishAt(e.target.value)}
                className="seller-input mt-2 rounded-xl px-3.5 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitListing('DRAFT')}
                className="seller-btn-secondary rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-60"
              >
                Save as Draft
              </button>
              {scheduledPublishAt && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmitListing('SCHEDULE')}
                  className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl border-orange-300 bg-orange-50 px-5 py-3 text-sm font-bold text-orange-700 disabled:opacity-60"
                >
                  <CalendarClock className="h-4 w-4" />
                  <span>Schedule Publish</span>
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmitListing('PUBLISH')}
                className="seller-btn-primary rounded-xl px-6 py-3 text-sm font-bold disabled:opacity-60"
              >
                {submitting
                  ? 'Saving...'
                  : editId
                    ? 'Save & Update Listing'
                    : 'Submit for Approval & Publish'}
              </button>
            </div>
          </div>
        )}

        {/* Navigation Controls */}
        <div className="mt-8 flex items-center justify-between border-t border-slate-100 pt-5">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Previous</span>
          </button>

          {step < STEPS.length - 1 && (
            <button
              type="button"
              onClick={handleNext}
              className="seller-btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold"
            >
              <span>Next Step</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Crop & Rotate Modal */}
      {cropIndex !== null && images[cropIndex] && (
        <ImageCropRotateModal
          imageUrl={images[cropIndex].url}
          onClose={() => setCropIndex(null)}
          onSaveFile={handleSaveCroppedImage}
        />
      )}

      {/* Save Template Modal */}
      {showTplModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-gray-900">Save as Reusable Template</h3>
            <input
              type="text"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="e.g. Verified Smartphone Template"
              className="seller-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTplModal(false)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTemplate}
                className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
              >
                Save Template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
