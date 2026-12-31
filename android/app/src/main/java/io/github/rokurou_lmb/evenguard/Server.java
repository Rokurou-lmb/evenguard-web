package io.github.rokurou_lmb.evenguard;

import android.content.Context;
import android.content.res.AssetManager;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.CompletableFuture;
import org.json.JSONObject;

/** The Evenguard server, which runs on this phone for as long as the app's process does. */
final class Server {
    private static CompletableFuture<String> address;

    static {
        System.loadLibrary("node");
        System.loadLibrary("evenguard");
    }

    private Server() {}

    private static native int runNode(String[] arguments, String log);

    /** Starts the server the first time, and answers with the address to open. */
    static synchronized CompletableFuture<String> start(Context context) {
        if (address == null) {
            address = new CompletableFuture<>();
            Context app = context.getApplicationContext();
            // Node.js expects the large stack that a main thread has.
            new Thread(null, () -> run(app, address), "node", 8 << 20).start();
        }
        return address;
    }

    private static void run(Context context, CompletableFuture<String> address) {
        try {
            File server = new File(context.getNoBackupFilesDir(), "server");
            deleteAll(server);
            copyAssets(context.getAssets(), "app", server);

            File answer = new File(context.getCacheDir(), "answer.json");
            Files.deleteIfExists(answer.toPath());
            new Thread(() -> waitFor(answer, address), "wait-for-server").start();

            String[] arguments = {
                "node",
                new File(server, "server.mjs").getPath(),
                new File(server, "web").getPath(),
                new File(context.getFilesDir(), "evenguard").getPath(),
                answer.getPath(),
            };
            int code = runNode(arguments, new File(context.getCacheDir(), "server.log").getPath());
            address.completeExceptionally(new IOException("The server stopped with code " + code + "."));
        } catch (IOException error) {
            address.completeExceptionally(error);
        }
    }

    private static void waitFor(File answer, CompletableFuture<String> address) {
        try {
            while (!address.isDone()) {
                Thread.sleep(50);
                // The file can exist for a moment before its text does.
                if (answer.length() == 0) continue;
                JSONObject result = new JSONObject(new String(Files.readAllBytes(answer.toPath())));
                if (result.has("address")) address.complete(result.getString("address"));
                else address.completeExceptionally(new IOException(result.getString("error")));
            }
        } catch (Exception error) {
            address.completeExceptionally(error);
        }
    }

    private static void copyAssets(AssetManager assets, String from, File to) throws IOException {
        String[] names = assets.list(from);
        if (names == null || names.length == 0) {
            try (InputStream input = assets.open(from)) {
                Files.copy(input, to.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            return;
        }
        Files.createDirectories(to.toPath());
        for (String name : names) copyAssets(assets, from + "/" + name, new File(to, name));
    }

    private static void deleteAll(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File each : inside) deleteAll(each);
        file.delete();
    }
}
