package ru.pomoshchnik.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Accessibility service used by the local phone-control agent.
 *
 * The agent receives a compact snapshot of the active screen (text, content
 * descriptions, editable/clickable flags and view ids) and acts on the node
 * ids without screenshots or pixel coordinates.
 */
public class AssistantAccessibilityService extends AccessibilityService {
    private static volatile AssistantAccessibilityService instance;

    private final Map<String, AccessibilityNodeInfo> nodes = new LinkedHashMap<>();
    private int nodeCounter = 0;

    public static AssistantAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isRunning() {
        return instance != null;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Snapshots are requested on demand; no continuous event processing.
    }

    @Override
    public void onInterrupt() {
        // Nothing to interrupt.
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        nodes.clear();
        super.onDestroy();
    }

    private static String textOf(CharSequence value, int max) {
        if (value == null) return "";
        String text = value.toString().replace("\r", " ").replace("\n", " ").trim();
        if (text.length() > max) text = text.substring(0, max) + "...";
        return text;
    }

    private String appLabel(CharSequence packageName) {
        if (packageName == null) return "";
        try {
            PackageManager manager = getPackageManager();
            ApplicationInfo info = manager.getApplicationInfo(packageName.toString(), 0);
            return manager.getApplicationLabel(info).toString();
        } catch (Exception ignored) {
            return packageName.toString();
        }
    }

    private static String simpleClassName(CharSequence className) {
        if (className == null) return "";
        String value = className.toString();
        int dot = value.lastIndexOf('.');
        return dot >= 0 ? value.substring(dot + 1) : value;
    }

    private void addNode(AccessibilityNodeInfo node, int depth, JSONArray result) throws Exception {
        String text = textOf(node.getText(), 350);
        String description = textOf(node.getContentDescription(), 350);
        String hint = "";
        if (Build.VERSION.SDK_INT >= 26) hint = textOf(node.getHintText(), 160);
        String viewId = "";
        try {
            viewId = node.getViewIdResourceName() == null ? "" : node.getViewIdResourceName();
        } catch (Exception ignored) {
            // Some providers throw for hidden nodes.
        }
        boolean clickable = node.isClickable();
        boolean editable = node.isEditable();
        boolean scrollable = node.isScrollable();
        boolean checkable = node.isCheckable();
        boolean selected = node.isSelected();
        boolean checked = node.isChecked();
        boolean focused = node.isFocused();
        boolean useful = !text.isEmpty()
                || !description.isEmpty()
                || !hint.isEmpty()
                || clickable
                || editable
                || scrollable
                || checkable
                || selected
                || checked
                || focused;
        if (useful) {
            nodeCounter++;
            String id = "n" + nodeCounter;
            nodes.put(id, node);
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("depth", depth);
            item.put("className", simpleClassName(node.getClassName()));
            item.put("text", text);
            item.put("description", description);
            item.put("hint", hint);
            item.put("viewId", viewId);
            item.put("clickable", clickable);
            item.put("editable", editable);
            item.put("scrollable", scrollable);
            item.put("checkable", checkable);
            item.put("checked", checked);
            item.put("selected", selected);
            item.put("focused", focused);
            item.put("enabled", node.isEnabled());
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            JSONObject rect = new JSONObject();
            rect.put("x", bounds.left);
            rect.put("y", bounds.top);
            rect.put("width", Math.max(0, bounds.width()));
            rect.put("height", Math.max(0, bounds.height()));
            item.put("bounds", rect);
            result.put(item);
        }
    }

    private void walk(AccessibilityNodeInfo node, int depth, int maxDepth, int maxNodes, JSONArray result) {
        if (node == null || result.length() >= maxNodes) return;
        try {
            addNode(node, depth, result);
        } catch (Exception ignored) {
            // Keep walking even if one node is broken.
        }
        if (depth >= maxDepth || result.length() >= maxNodes) return;
        int count = node.getChildCount();
        for (int index = 0; index < count && result.length() < maxNodes; index++) {
            AccessibilityNodeInfo child = null;
            try {
                child = node.getChild(index);
                if (child != null) walk(child, depth + 1, maxDepth, maxNodes, result);
            } catch (Exception ignored) {
                // Skip inaccessible children.
            }
        }
    }

    public synchronized JSONObject snapshot(int maxElements, int maxDepth) throws Exception {
        nodes.clear();
        nodeCounter = 0;
        JSONObject result = new JSONObject();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            result.put("ok", false);
            result.put("error", "No active window. Open an app and try again.");
            return result;
        }
        CharSequence packageName = root.getPackageName();
        result.put("ok", true);
        result.put("packageName", packageName == null ? "" : packageName.toString());
        result.put("appLabel", appLabel(packageName));
        JSONArray items = new JSONArray();
        walk(root, 0, Math.max(1, Math.min(20, maxDepth)), Math.max(20, Math.min(400, maxElements)), items);
        result.put("nodes", items);
        result.put("truncated", items.length() >= maxElements);
        return result;
    }

    private AccessibilityNodeInfo clickableAncestor(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        for (int level = 0; level < 7 && current != null; level++) {
            if (current.isClickable()) return current;
            AccessibilityNodeInfo parent = current.getParent();
            if (parent == null) break;
            current = parent;
        }
        return null;
    }

    private AccessibilityNodeInfo scrollableAncestor(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = node;
        for (int level = 0; level < 7 && current != null; level++) {
            if (current.isScrollable()) return current;
            AccessibilityNodeInfo parent = current.getParent();
            if (parent == null) break;
            current = parent;
        }
        return null;
    }

    private boolean setText(AccessibilityNodeInfo node, String text) {
        Bundle arguments = new Bundle();
        arguments.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments)) return true;
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments)) return true;
        try {
            ClipboardManager clipboard =
                    (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard != null) {
                clipboard.setPrimaryClip(ClipData.newPlainText("Assistant", text));
                return node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
            }
        } catch (Exception ignored) {
            // fall through
        }
        return false;
    }

    private boolean swipe(String action) {
        if (Build.VERSION.SDK_INT < 24) return false;
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        float width = metrics.widthPixels;
        float height = metrics.heightPixels;
        float startX = width / 2f;
        float startY = height / 2f;
        float endX = startX;
        float endY = startY;
        switch (action) {
            case "swipe_up":
                startY = height * 0.72f;
                endY = height * 0.28f;
                break;
            case "swipe_down":
                startY = height * 0.28f;
                endY = height * 0.72f;
                break;
            case "swipe_left":
                startX = width * 0.78f;
                endX = width * 0.22f;
                break;
            case "swipe_right":
                startX = width * 0.22f;
                endX = width * 0.78f;
                break;
            default:
                return false;
        }
        Path path = new Path();
        path.moveTo(startX, startY);
        path.lineTo(endX, endY);
        GestureDescription.StrokeDescription stroke =
                new GestureDescription.StrokeDescription(path, 0, 260);
        GestureDescription gesture = new GestureDescription.Builder()
                .addStroke(stroke)
                .build();
        return dispatchGesture(gesture, null, null);
    }

    public synchronized JSONObject action(String id, String action, String text) throws Exception {
        JSONObject result = new JSONObject();
        String normalized = action == null ? "" : action.trim().toLowerCase();
        if (normalized.startsWith("swipe_")) {
            if (!swipe(normalized)) throw new Exception("Swipe gesture was rejected or unsupported on this Android version.");
            result.put("ok", true);
            result.put("action", normalized);
            return result;
        }
        if (normalized.startsWith("global_")) {
            int global = -1;
            switch (normalized) {
                case "global_back": global = GLOBAL_ACTION_BACK; break;
                case "global_home": global = GLOBAL_ACTION_HOME; break;
                case "global_recents": global = GLOBAL_ACTION_RECENTS; break;
                case "global_notifications": global = GLOBAL_ACTION_NOTIFICATIONS; break;
                case "global_quick_settings": global = GLOBAL_ACTION_QUICK_SETTINGS; break;
            }
            if (global < 0) throw new Exception("Unknown global action: " + action);
            if (!performGlobalAction(global)) throw new Exception("Global action was rejected");
            result.put("ok", true);
            result.put("action", normalized);
            return result;
        }

        AccessibilityNodeInfo node = id == null ? null : nodes.get(id);
        if (node == null) throw new Exception("Element id not found or the screen changed. Take a new snapshot.");

        boolean ok = false;
        switch (normalized) {
            case "click": {
                AccessibilityNodeInfo target = clickableAncestor(node);
                if (target != null) ok = target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                if (!ok) ok = node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                break;
            }
            case "long_click": {
                AccessibilityNodeInfo target = clickableAncestor(node);
                if (target != null) ok = target.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK);
                if (!ok) ok = node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK);
                break;
            }
            case "focus":
                ok = node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                break;
            case "set_text":
                ok = setText(node, text == null ? "" : text);
                break;
            case "select":
                ok = node.performAction(AccessibilityNodeInfo.ACTION_SELECT);
                break;
            case "scroll_forward":
            case "scroll_backward": {
                AccessibilityNodeInfo target = scrollableAncestor(node);
                if (target == null) target = node;
                int direction = "scroll_backward".equals(normalized)
                        ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                        : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD;
                ok = target.performAction(direction);
                break;
            }
            default:
                throw new Exception("Unknown phone action: " + action);
        }
        if (!ok) throw new Exception("The app did not accept this action.");
        result.put("ok", true);
        result.put("action", normalized);
        return result;
    }

    public synchronized JSONObject openApp(String query) throws Exception {
        String needle = query == null ? "" : query.trim().toLowerCase();
        if (needle.isEmpty()) throw new Exception("No app name was provided.");
        if (needle.startsWith("http://") || needle.startsWith("https://")) {
            Intent intent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(query));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return new JSONObject().put("ok", true).put("url", query);
        }
        PackageManager manager = getPackageManager();
        Intent main = new Intent(Intent.ACTION_MAIN);
        main.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = manager.queryIntentActivities(main, 0);
        ResolveInfo best = null;
        int bestScore = -1;
        for (ResolveInfo info : apps) {
            String label = info.loadLabel(manager).toString();
            String packageName = info.activityInfo.packageName;
            String lowerLabel = label.toLowerCase();
            String lowerPackage = packageName.toLowerCase();
            int score = -1;
            if (lowerPackage.equals(needle) || lowerLabel.equals(needle)) score = 100;
            else if (lowerPackage.contains(needle)) score = 80;
            else if (lowerLabel.startsWith(needle)) score = 60;
            else if (lowerLabel.contains(needle)) score = 40;
            if (score > bestScore) {
                bestScore = score;
                best = info;
            }
        }
        if (best == null || bestScore < 0) throw new Exception("App not found: " + query);
        Intent launch = manager.getLaunchIntentForPackage(best.activityInfo.packageName);
        if (launch == null) throw new Exception("This app cannot be launched: " + query);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        startActivity(launch);
        JSONObject result = new JSONObject();
        result.put("ok", true);
        result.put("packageName", best.activityInfo.packageName);
        result.put("label", best.loadLabel(manager).toString());
        return result;
    }

    public synchronized JSONObject currentApp() {
        JSONObject result = new JSONObject();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            try {
                result.put("ok", false);
                result.put("error", "No active window");
            } catch (Exception ignored) {}
            return result;
        }
        CharSequence packageName = root.getPackageName();
        try {
            result.put("ok", true);
            result.put("packageName", packageName == null ? "" : packageName.toString());
            result.put("appLabel", appLabel(packageName));
        } catch (Exception ignored) {}
        return result;
    }
}
