import groovy.json.JsonSlurper
import java.net.URI
import java.security.MessageDigest

plugins {
    id("com.android.application")
}

val repository = rootDir.parentFile
val release = (JsonSlurper().parse(repository.resolve("package.json")) as Map<*, *>)["version"] as String
val (major, minor, patch) = release.substringBefore("-").split(".").map(String::toInt)

// Node.js built for Android. No newer version of it exists.
val nodeVersion = "18.20.4"
val nodeSha256 = "bd7321eaa1a7602fbe0bb87302df2d79d87835cf4363fbdd17c350dbb485c2af"
val nodeDir = layout.buildDirectory.dir("node").get().asFile
val serverDir = layout.buildDirectory.dir("server").get().asFile

android {
    namespace = "io.github.rokurou_lmb.evenguard"
    compileSdk = 36
    ndkVersion = "27.3.13750724"

    defaultConfig {
        applicationId = "io.github.rokurou_lmb.evenguard.test"
        minSdk = 30
        targetSdk = 36
        versionName = release
        versionCode = major * 10_000 + minor * 100 + patch
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
        externalNativeBuild {
            cmake { arguments += listOf("-DANDROID_STL=c++_shared", "-DNODE_DIR=$nodeDir/bin") }
        }
    }

    signingConfigs {
        // This key is public, so it proves nothing about who built an APK. It only lets a newer test version
        // replace an older one without losing its data.
        create("test") {
            storeFile = file("test.keystore")
            storePassword = "evenguard"
            keyAlias = "test"
            keyPassword = "evenguard"
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs["test"] }
    }

    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt") } }
    sourceSets["main"].assets.srcDir(serverDir)
    sourceSets["main"].jniLibs.srcDir("$nodeDir/bin")
    // Compresses Node.js, which makes the APK much smaller.
    packaging { jniLibs { useLegacyPackaging = true } }
}

val fetchNode by tasks.registering {
    outputs.dir(nodeDir)
    doLast {
        val url = "https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v$nodeVersion/nodejs-mobile-v$nodeVersion-android.zip"
        val zip = temporaryDir.resolve("node.zip")
        URI(url).toURL().openStream().use { input -> zip.outputStream().use { input.copyTo(it) } }
        val sha256 = MessageDigest.getInstance("SHA-256").digest(zip.readBytes()).joinToString("") { "%02x".format(it) }
        check(sha256 == nodeSha256) { "The download of Node.js is not the expected file: $sha256" }
        copy {
            from(zipTree(zip)) { include("bin/arm64-v8a/*", "bin/x86_64/*") }
            into(nodeDir)
        }
    }
}

// The page and the server come from `npm run build:phone`.
val copyServer by tasks.registering(Sync::class) {
    val dist = repository.resolve("dist")
    doFirst { check(dist.resolve("phone/server.mjs").exists()) { "Run `npm run build:phone` first." } }
    from(dist.resolve("web")) { into("app/web") }
    from(dist.resolve("phone")) { into("app") }
    into(serverDir)
}

tasks.named("preBuild") { dependsOn(fetchNode, copyServer) }
