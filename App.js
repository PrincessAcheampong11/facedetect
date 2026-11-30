import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';

const API_URL = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === 'web' ? '' : 'http://127.0.0.1:8000')
).replace(/\/$/, '');
const CONFIDENCE_OPTIONS = [0.25, 0.5, 0.75];

export default function App() {
  const { width: screenWidth } = useWindowDimensions();
  const previewWidth = Math.min(Math.max(screenWidth - 32, 0), 900);
  const [asset, setAsset] = useState(null);
  const [confidence, setConfidence] = useState(0.25);
  const [prediction, setPrediction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [serviceMessage, setServiceMessage] = useState('Checking detector…');
  const [modelReady, setModelReady] = useState(false);
  const [checkingService, setCheckingService] = useState(true);
  const [healthCheck, setHealthCheck] = useState(0);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installHelp, setInstallHelp] = useState('');
  const [isInstalled, setIsInstalled] = useState(false);

  const previewHeight = useMemo(() => {
    if (!asset?.width || !asset.height) return previewWidth * 0.75;
    return previewWidth * (asset.height / asset.width);
  }, [asset, previewWidth]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    setCheckingService(true);

    async function checkService() {
      try {
        const response = await fetch(`${API_URL}/health`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || 'Detector service is unavailable.');
        if (!active) return;
        if (data.configured) {
          setModelReady(true);
          setServiceMessage(`Ultralytics endpoint configured · ${data.target_class}`);
        } else {
          setModelReady(false);
          setServiceMessage(data.message || 'Ultralytics endpoint is not configured.');
        }
      } catch {
        if (active) {
          setModelReady(false);
          setServiceMessage('Detector API not connected. Check that the backend is running and EXPO_PUBLIC_API_URL points to it.');
        }
      } finally {
        clearTimeout(timeout);
        if (active) setCheckingService(false);
      }
    }

    checkService();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [healthCheck]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;

    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    setIsInstalled(standalone);

    const handleInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setInstallHelp('');
      window.__pwaInstallPrompt = null;
    };

    setInstallPrompt(window.__pwaInstallPrompt || null);
    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  async function chooseImage(fromCamera = false) {
    setError('');
    setPrediction(null);
    try {
      if (fromCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setError('Allow camera access to take a photo.');
          return;
        }
      }
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (!result.canceled && result.assets[0]) setAsset(result.assets[0]);
    } catch {
      setError('Could not open the image picker. Please try again.');
    }
  }

  async function detect() {
    if (!asset) return;
    setLoading(true);
    setError('');
    setPrediction(null);
    try {
      const form = new FormData();
      const fileName = asset.fileName || 'image.jpg';
      const mimeType = asset.mimeType || 'image/jpeg';
      if (Platform.OS === 'web') {
        const blob = await (await fetch(asset.uri)).blob();
        form.append('file', blob, fileName);
      } else {
        form.append('file', { uri: asset.uri, name: fileName, type: mimeType });
      }
      form.append('confidence', String(confidence));
      form.append('image_width', String(asset.width || 0));
      form.append('image_height', String(asset.height || 0));
      const response = await fetch(`${API_URL}/predict`, { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Detection failed.');
      setPrediction(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reach the detector.');
    } finally {
      setLoading(false);
    }
  }

  function clearImage() {
    setAsset(null);
    setPrediction(null);
    setError('');
  }

  async function installApp() {
    setInstallHelp('');
    if (isInstalled) return;

    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        if (choice.outcome === 'accepted') setIsInstalled(true);
        else setInstallHelp('Installation was cancelled.');
      } catch {
        setInstallHelp('The install prompt could not be opened. Use your browser menu to install the app.');
      } finally {
        setInstallPrompt(null);
        window.__pwaInstallPrompt = null;
      }
      return;
    }

    const userAgent = window.navigator.userAgent;
    const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent)
      || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    setInstallHelp(isAppleMobile
      ? 'To install on iPhone or iPad, tap Share in Safari, then choose Add to Home Screen.'
      : 'Open your browser menu and choose Install app or Add to Home screen. Installation requires HTTPS or localhost.');
  }

  const highest = prediction?.detections[0];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.shell}>
        <View style={styles.topline}>
          <View style={styles.brandIdentity}>
            <View style={styles.brandMark}><Text style={styles.brandGlyph}>P</Text></View>
            <Text style={styles.brand}>Princess Detector</Text>
          </View>
          {Platform.OS === 'web' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isInstalled ? 'App installed' : 'Install Princess Detector'}
              disabled={isInstalled}
              onPress={installApp}
              style={[styles.installButton, isInstalled && styles.primaryDisabled]}
            >
              <Text style={styles.installButtonText}>{isInstalled ? 'Installed' : 'Install app'}</Text>
            </Pressable>
          ) : null}
        </View>
        {installHelp ? <Text accessibilityLiveRegion="polite" style={styles.installHelp}>{installHelp}</Text> : null}
        <Text style={styles.title}>Find the Princess class</Text>
        <Text style={styles.subtitle}>Choose or take a photo. The detector will mark each matching object with a box.</Text>
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, modelReady ? styles.statusReady : styles.statusOff]} />
          <Text style={styles.statusText}>{serviceMessage}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry detector connection"
            disabled={checkingService}
            onPress={() => setHealthCheck((value) => value + 1)}
            style={styles.retryButton}
          >
            {checkingService
              ? <ActivityIndicator size="small" color="#2364AA" />
              : <Text style={styles.retryButtonText}>Retry</Text>}
          </Pressable>
        </View>

        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => chooseImage(false)} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Choose a photo</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => chooseImage(true)} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Use camera</Text>
          </Pressable>
          {asset ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear selected image and detections"
              disabled={loading}
              onPress={clearImage}
              style={[styles.secondaryButton, loading && styles.primaryDisabled]}
            >
              <Text style={styles.secondaryButtonText}>Clear photo</Text>
            </Pressable>
          ) : null}
        </View>

        {asset ? (
          <View style={[styles.preview, { width: previewWidth, height: previewHeight }]}>
            <Image source={{ uri: asset.uri }} style={{ width: previewWidth, height: previewHeight }} resizeMode="stretch" />
            {prediction?.detections.map((item, index) => {
              const box = Array.isArray(item.box)
                ? item.box
                : [item.box?.x1, item.box?.y1, item.box?.x2, item.box?.y2];
              const [x1, y1, x2, y2] = box.map((value) => Number(value));
              if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
              if (x2 <= x1 || y2 <= y1) return null;
              const left = x1 * previewWidth;
              const top = y1 * previewHeight;
              const boxWidth = Math.max(1, (x2 - x1) * previewWidth);
              const boxHeight = Math.max(1, (y2 - y1) * previewHeight);
              return (
                <View
                  key={`${item.class_name}-${index}`}
                  pointerEvents="none"
                  style={[styles.box, { left, top, width: boxWidth, height: boxHeight }]}
                >
                  <Text style={[styles.boxLabel, { top: top < 24 ? 0 : -24 }]}>
                    {item.class_name} {(item.confidence * 100).toFixed(0)}%
                  </Text>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={[styles.dropzone, { width: previewWidth }]}>
            <Text style={styles.dropIcon}>＋</Text>
            <Text style={styles.dropTitle}>Add an image to begin</Text>
          <Text style={styles.dropHint}>JPEG, PNG, or WebP · up to 4 MB</Text>
          </View>
        )}

        <View style={styles.thresholdSection}>
          <Text style={styles.sectionLabel}>Minimum confidence</Text>
          <View style={styles.thresholdOptions}>
            {CONFIDENCE_OPTIONS.map((value) => (
              <Pressable key={value} onPress={() => setConfidence(value)} style={[styles.threshold, confidence === value && styles.thresholdSelected]}>
                <Text style={[styles.thresholdText, confidence === value && styles.thresholdTextSelected]}>{Math.round(value * 100)}%</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!asset || loading}
          onPress={detect}
          style={[styles.primaryButton, (!asset || loading) && styles.primaryDisabled]}
        >
          {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Detect Princess</Text>}
        </Pressable>

        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {prediction ? (
          <View style={styles.result}>
            <Text style={styles.resultTitle}>{prediction.detections.length ? `${prediction.detections.length} detection${prediction.detections.length === 1 ? '' : 's'} found` : 'No Princess detected'}</Text>
            {highest ? <Text style={styles.resultDetail}>Highest confidence: {(highest.confidence * 100).toFixed(1)}%</Text> : <Text style={styles.resultDetail}>Try another image or lower the confidence setting.</Text>}
          </View>
        ) : null}
        <Text style={styles.privacy}>Images are sent to your configured detector API for analysis and are not saved by this app or its API. Use Clear photo to remove the image and results from this screen. Temporary device/browser caching and the detector provider's data handling are outside this app's control.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { minHeight: '100%', backgroundColor: '#F4F7FB', paddingHorizontal: 16, paddingVertical: 28, alignItems: 'center' },
  shell: { width: '100%', maxWidth: 980, alignItems: 'flex-start' },
  topline: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 20 },
  brandIdentity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#14263D', alignItems: 'center', justifyContent: 'center' },
  brandGlyph: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  brand: { color: '#14263D', fontWeight: '700', fontSize: 16 },
  installButton: { backgroundColor: '#2364AA', borderRadius: 11, paddingVertical: 10, paddingHorizontal: 15 },
  installButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  installHelp: { color: '#526579', fontSize: 13, lineHeight: 19, marginBottom: 12 },
  title: { color: '#14263D', fontSize: 34, fontWeight: '800', letterSpacing: -0.6, marginBottom: 8 },
  subtitle: { color: '#5D6B7B', fontSize: 16, lineHeight: 24, maxWidth: 720 },
  statusRow: { width: '100%', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 18, marginBottom: 18 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  statusReady: { backgroundColor: '#18A566' },
  statusOff: { backgroundColor: '#D59A24' },
  statusText: { color: '#58697A', fontSize: 13, flexShrink: 1 },
  retryButton: { minWidth: 48, minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  retryButtonText: { color: '#2364AA', fontSize: 13, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  secondaryButton: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D8E1EB', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18 },
  secondaryButtonText: { color: '#203954', fontSize: 14, fontWeight: '700' },
  dropzone: { minHeight: 260, borderWidth: 1, borderStyle: 'dashed', borderColor: '#BDD0E1', borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  dropIcon: { color: '#2364AA', fontSize: 36, marginBottom: 10 },
  dropTitle: { color: '#22364D', fontSize: 17, fontWeight: '700' },
  dropHint: { color: '#738295', fontSize: 13, marginTop: 7 },
  preview: { position: 'relative', overflow: 'hidden', backgroundColor: '#E9EEF4', borderRadius: 14, alignSelf: 'center' },
  box: { position: 'absolute', borderColor: '#22D47A', borderWidth: 3, backgroundColor: 'rgba(34, 212, 122, 0.06)' },
  boxLabel: { position: 'absolute', left: 0, backgroundColor: '#123D2A', color: '#FFFFFF', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 4, fontSize: 12, fontWeight: '700', overflow: 'hidden' },
  thresholdSection: { marginTop: 20 },
  sectionLabel: { color: '#36495E', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  thresholdOptions: { flexDirection: 'row', gap: 8 },
  threshold: { minWidth: 66, paddingVertical: 9, alignItems: 'center', borderColor: '#D8E1EB', borderWidth: 1, borderRadius: 9, backgroundColor: '#FFFFFF' },
  thresholdSelected: { backgroundColor: '#E9F2FC', borderColor: '#2364AA' },
  thresholdText: { color: '#526579', fontWeight: '600', fontSize: 13 },
  thresholdTextSelected: { color: '#1F5B9D' },
  primaryButton: { width: '100%', maxWidth: 420, minHeight: 50, borderRadius: 12, backgroundColor: '#2364AA', alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  primaryDisabled: { opacity: 0.5 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  error: { color: '#A52B2B', fontSize: 14, marginTop: 14 },
  result: { width: '100%', maxWidth: 420, marginTop: 18, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#EAF6EF' },
  resultTitle: { color: '#175C38', fontSize: 16, fontWeight: '800' },
  resultDetail: { color: '#4A6657', fontSize: 13, marginTop: 4 },
  privacy: { color: '#8491A0', fontSize: 12, lineHeight: 18, marginTop: 26, maxWidth: 720 },
});
